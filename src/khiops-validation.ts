/**
 * Classifying a native check and locating parser errors in the saved dictionary.
 *
 * Free of any VS Code dependency.
 */
import { tokenName, type KdicToken } from './kdic-lexer';
import type { KhiopsProcessResult } from './khiops-runner';
import { RULE_MAPS } from './rule-maps';
import { parseCall } from './syntax/call-tree';
import {
  createScopeContext, describeArgument, describeCall, dictionaryScope, operandScope, type CallDescription,
} from './semantics/call-scopes';
import { scanDocument, type ScannedDocument } from './syntax/scan-document';
import type { Declaration } from './syntax/structure';

/** An actionable parser error, excluding redundant cancellation summaries. */
export interface KhiopsErrorLocation {
  /** Zero-based line of the error in the dictionary file. */
  line: number;
  message: string;
}

/** `error : … Line 7 : Missing ';'` — Khiops names the line itself. */
const ERROR_WITH_LINE = /\bLine\s+(\d+)\s*:\s*(.+)$/;
const PROCESS_ERROR = /^\s*(?:Khiops\.log\s+)?(?:fatal\s+)?error\s*:\s*(.+)$/i;
/** Summary lines that repeat errors already reported individually. */
const SUMMARY = /Errors detected during parsing|Read cancelled/i;

/** Returns errors printed by Khiops without treating ordinary output as an error. */
export function khiopsErrorMessages(output: string): string[] {
  return output.split(/\r?\n/)
    .map(line => PROCESS_ERROR.exec(line)?.[1].trim())
    .filter((message): message is string => Boolean(message));
}

/** A completed rejection can exit zero; an interrupted run cannot give a trustworthy verdict. */
export type KhiopsCheck = KhiopsProcessResult & (
  | { verdict: 'accepts' }
  | { verdict: 'rejects'; errors: string[] }
  | { verdict: 'unknown'; reason: string }
);

/** Preserve output and process status even when scenario setup or the launch itself failed. */
export function classifyKhiopsRun(run: KhiopsProcessResult): KhiopsCheck {
  const { error, output } = run;
  if (error && (error.killed || error.signal || typeof error.code !== 'number')) {
    return { ...run, verdict: 'unknown', reason: `Khiops could not complete: ${error.message}` };
  }
  const errors = khiopsErrorMessages(output);
  if (errors.length) { return { ...run, verdict: 'rejects', errors }; }
  if (error) { return { ...run, verdict: 'unknown', reason: `Khiops exited unsuccessfully: ${error.message}` }; }
  return { ...run, verdict: 'accepts' };
}

/*
 * Khiops prints names decoded: no backquotes, a doubled backquote written once, and
 * spaces or colons left as they are. They are compared as such with the decoded names
 * of the document, and delimited by the fixed words around them.
 */
/** `Variable v not found (in dictionary D)` — v is used in a derivation but declared nowhere in D. */
const VARIABLE_NOT_FOUND = /\b(?:Sparse variable block|Variable) (.+) not found \(in dictionary (.+)\)$/i;
/** `Dictionary D : Variable v : …` — an error about the declaration of v. */
const DECLARED_VARIABLE = /\bDictionary (.+?) : Variable (.+?) : /i;

/** The declarations of every dictionary called `dictionaryName`, in document order. */
function declarationsOf(scan: ScannedDocument, dictionaryName: string): Declaration[] {
  return scan.structure.dictionaries
    .filter(dictionary => dictionary.header.name && tokenName(dictionary.header.name) === dictionaryName)
    .flatMap(dictionary => dictionary.declarations);
}

/** Both names can contain slashes and other punctuation. */
function referenceKey(dictionary: string, variable: string): string {
  return JSON.stringify([dictionary, variable]);
}

/** Uses of a name in one native result. Excess messages fall back to the first use. */
interface References {
  lines: number[];
  next: number;
}

/** Finds the lines of a document by what an error message names; scans the document at most once. */
class ErrorLocator {
  private scanned: ScannedDocument | undefined;
  private references?: Map<string, References>;

  constructor(private readonly text: string) {}

  /** Explicit line numbers need no syntax analysis. */
  private get scan(): ScannedDocument {
    return this.scanned ??= scanDocument(this.text);
  }

  /** The line declaring `variableName` in `dictionaryName`; undefined unless exactly one declaration matches. */
  declarationLine(dictionaryName: string, variableName: string): number | undefined {
    const matches = declarationsOf(this.scan, dictionaryName).filter(declaration => declaration.nameText === variableName);
    return matches.length === 1 ? this.lineOf(matches[0].start) : undefined;
  }

  /**
   * The line of the next unreported use of `variableName` that Khiops looks up in `dictionaryName`: a use
   * in one of its derivations, or in another dictionary's where a table rule's operand is that table's.
   * Khiops reports every use, in document order, so the n-th error belongs to the n-th use.
   */
  nextReferenceLine(dictionaryName: string, variableName: string): number | undefined {
    this.references ??= this.indexReferences();
    const uses = this.references.get(referenceKey(dictionaryName, variableName));
    return uses && (uses.lines[uses.next++] ?? uses.lines[0]);
  }

  /** Build the index only for a missing-name message, discarding each tree before the next derivation. */
  private indexReferences(): Map<string, References> {
    const references = new Map<string, References>();
    const { tokens, structure } = this.scan;
    const context = createScopeContext(structure, RULE_MAPS);
    for (const dictionary of structure.dictionaries) {
      const scope = dictionaryScope(dictionary, context);
      for (const { start, end } of dictionary.derivations) {
        const call = parseCall(tokens, start, end, { outputRules: context.rules.outputTypes });
        if (call) { this.collectUses(describeCall(call, scope, scope, context), references); }
      }
    }
    return references;
  }

  /** Walk inputs only: rule names and mapped output names are not reads. */
  private collectUses(description: CallDescription, references: Map<string, References>): void {
    description.call.args.forEach((arg, position) => {
      const site = describeArgument(description, position);
      const scope = operandScope(site, arg.kind === 'upper' ? arg.dots.length : 0);
      const input = arg.kind === 'upper' ? arg.argument : arg;
      if (input.kind === 'call') {
        this.collectUses(describeCall(input.call, scope, site.anchor, description.context), references);
      } else if (input.kind === 'variable' && scope?.dictionary.header.name) {
        const key = referenceKey(tokenName(scope.dictionary.header.name), tokenName(input.token));
        const uses = references.get(key) ?? { lines: [], next: 0 };
        uses.lines.push(this.lineOf(input.token));
        references.set(key, uses);
      }
    });
  }

  /** Zero-based editor line for the start of a token. */
  private lineOf(token: KdicToken): number {
    return this.scan.document.positionAt(token.start).line;
  }
}

/**
 * Locates an error that carries no line number but names its dictionary and
 * variable: at the variable's declaration, or, when the variable is missing, at its use.
 */
function locateByName(message: string, locator: ErrorLocator): number | undefined {
  const missing = VARIABLE_NOT_FOUND.exec(message);
  if (missing) { return locator.nextReferenceLine(missing[2], missing[1]); }

  const declared = DECLARED_VARIABLE.exec(message);
  return declared ? locator.declarationLine(declared[1], declared[2]) : undefined;
}

/**
 * Extracts the errors from Khiops output and places each one on a line of the
 * dictionary file: the line Khiops reports, else the declaration or use the
 * message names, else the first line.
 */
export function parseKhiopsErrorLocations(output: string, documentText: string): KhiopsErrorLocation[] {
  const locations: KhiopsErrorLocation[] = [];
  const locator = new ErrorLocator(documentText);
  for (const message of khiopsErrorMessages(output)) {
    const withLine = ERROR_WITH_LINE.exec(message);
    if (withLine) {
      locations.push({ line: Math.max(0, Number.parseInt(withLine[1], 10) - 1), message: withLine[2].trim() });
      continue;
    }

    if (SUMMARY.test(message)) { continue; }
    locations.push({ line: locateByName(message, locator) ?? 0, message });
  }
  return locations;
}
