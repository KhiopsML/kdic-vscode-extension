/**
 * Built-in KDIC validation.
 *
 * Free of any VS Code dependency, so it runs both inside the extension and in
 * the standalone smoke-test CLI. Validation is structural and best-effort;
 * the native Khiops parser stays authoritative for complete semantics.
 *
 * `scanDocument` reads the current revision once. Validation publishes its syntax issues after checking
 * delimiters, then checks the same significant-token indices. This list is the one place that
 * describes the pipeline: keep it up to date when a check is added, moved or removed.
 *  1. delimiters      — unclosed, unmatched or wrongly nested `() [] {}`                 (delimiters.ts)
 *  2. metadata        — locates the `<key>` and `<key=value>` tags, reports malformed ones (metadata.ts)
 *  3. structure       — one token walk: dictionaries (header, `Root`), declarations (`[key]`, in a variable
 *                       block or not) and variable blocks (members, tail); reports a missing `;`, an invalid
 *                       name, a word after a name and a statement that does not start with a type (structure.ts)
 *  4. format metadata — `DateFormat` and co. on a variable of another type, without a string, or with an
 *                       unknown format                                                     (format-metadata.ts)
 *  5. variable blocks — member types, no individual derivation, named and terminated tail, default value
 *                       and unique, consistent `VarKey` (integer 1 to 10⁹ or non-empty string) (variable-blocks.ts)
 *  6. constants       — numerical and categorical constants in derivations                (constants.ts)
 *  7. dictionaries    — name lengths, names used twice (variables and blocks), spaces at the end of names,
 *                       dictionaries declared twice, key fields, `Table(X)`/`Entity(X)` targets (dictionaries.ts)
 *  8. relations       — multi-table schema: root key, root as a component, key lengths along native
 *                       relations, external entities                                       (relations.ts)
 *  9. rule calls      — each derivation parsed into a tree of calls: return types and argument types
 *                       (variables, constants, nested calls), each operand checked in the dictionary it is
 *                       resolved in; for the rules that build instances, the target names after `:` (declared,
 *                       typed, as many as the operands) and the rules Khiops rejects as an operand (rule-calls.ts)
 * 10. line grammar    — stray text after `;` and unrecognized lines outside parsed ranges (line-grammar.ts)
 */
import type { KdicDocument } from './kdic-text-document';
import type { RuleMaps } from './rule-maps';
import { scanDocument, type SyntaxIssue } from './syntax/scan-document';
import { checkConstants } from './validation/constants';
import { checkDelimiters } from './validation/delimiters';
import { DiagnosticCollector, type KdicDiagnostic } from './validation/diagnostics';
import { checkDictionaries } from './validation/dictionaries';
import { checkFormatMetadata } from './validation/format-metadata';
import { checkLineGrammar } from './validation/line-grammar';
import { checkRelations } from './validation/relations';
import { checkRuleCalls } from './validation/rule-calls';
import { checkVariableBlocks } from './validation/variable-blocks';

export { Severity } from './validation/diagnostics';
export type { KdicDiagnostic } from './validation/diagnostics';
export type { KdicDocument } from './kdic-text-document';

/** Only unfinished declarations on the last or active line are withheld while typing. */
function reportSyntax(issues: SyntaxIssue[], out: DiagnosticCollector, cursorLine?: number): void {
  for (const issue of issues) {
    if ('message' in issue) {
      out.at(issue.start, issue.end - issue.start, issue.message);
      continue;
    }
    const start = out.document.positionAt(issue.start);
    if (start.line < out.document.lineCount - 1 && start.line !== cursorLine) {
      out.atLine(start, out.document.lineAt(start.line).text.trimEnd().length,
        "Missing ';' at end of variable declaration.");
    }
  }
}

/**
 * Validates a KDIC document and returns its diagnostics.
 *
 * @param document   any object satisfying `KdicDocument`
 * @param rules      derivation-rule lookup tables, from `buildRuleMaps()`
 * @param cursorLine line being edited, if any: its unfinished declaration is not reported
 */
export function validate(document: KdicDocument, rules: RuleMaps, cursorLine?: number): KdicDiagnostic[] {
  const out = new DiagnosticCollector(document);
  const scan = scanDocument(document);
  const { allTokens, tokens, metadata, structure, issues } = scan;

  checkDelimiters(allTokens, out);
  reportSyntax(issues, out, cursorLine);
  const declarations = structure.dictionaries.flatMap(dictionary => dictionary.declarations);
  checkFormatMetadata(declarations, tokens, metadata, out);
  checkVariableBlocks(structure, tokens, metadata, out);
  checkConstants(declarations, tokens, metadata, out);

  checkDictionaries(structure, out);
  checkRelations(structure, out);
  checkRuleCalls(structure, tokens, rules, out);
  checkLineGrammar(scan, out);
  return out.diagnostics;
}
