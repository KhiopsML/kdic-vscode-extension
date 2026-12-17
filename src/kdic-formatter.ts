/** Lossless KDIC whitespace layout. Each phase reads positions from its own text revision. */
import { tokenizeKdic, type KdicToken } from './kdic-lexer';
import { parseCall, type RuleCall } from './syntax/call-tree';
import { scanDocument, type ScannedDocument } from './syntax/scan-document';
import type { Derivation } from './syntax/structure';

const UNUSED_WIDTH = 'Unused '.length;

/** Indentation settings supplied by VS Code's formatting request. */
export interface KdicFormattingOptions {
  tabSize: number;
  maxLineLength?: number;
}

/** A physical line with original indentation and its target column for this phase. */
interface SourceLine {
  start: number;
  end: number;
  tokens: KdicToken[];
  typeColumn: number;
  original: number;
  columns: number;
}

/** A whitespace edit covering the half-open source range [start, end). */
interface Replacement {
  start: number;
  end: number;
  text: string;
}

/** Formats safe regions without requiring a recognized rule or successful validation. */
export function formatKdic(text: string, options: KdicFormattingOptions): string | undefined {
  if (/\r(?!\n)/.test(text)) { return undefined; }
  const scan = scanDocument(text);
  const tabSize = Math.max(1, Math.floor(options.tabSize));
  const lines = sourceLines(scan, tabSize);
  if (!lines) { return undefined; }

  const spaced = indentLines(scan, lines);
  let formatted = spaced;
  if (scan.structure.dictionaries.some(dictionary => dictionary.derivations.length)) {
    const current = spaced === text ? scan : scanDocument(spaced);
    formatted = new CallLayout(current, options.maxLineLength ?? 120).wrap();
  }
  return formatted === text || sameTokens(scan.allTokens, tokenizeKdic(formatted)) ? formatted : undefined;
}

/** Assigns positioned tokens to lines and rejects ambiguous braces before generating any edits. */
function sourceLines({ text, allTokens }: ScannedDocument, tabSize: number): SourceLine[] | undefined {
  const lines: SourceLine[] = [];
  let depth = 0;
  let cursor = 0;
  let start = 0;
  while (start <= text.length) {
    const newline = text.indexOf('\n', start);
    const end = newline === -1 ? text.length : newline;
    const tokens: KdicToken[] = [];
    const before = depth;
    while (cursor < allTokens.length && allTokens[cursor].start < end) {
      const token = allTokens[cursor++];
      tokens.push(token);
      if (token.text === '{') { depth++; }
      if (token.text === '}') { depth--; }
      if (depth < 0 || depth > 2) { return undefined; }
    }
    const indentation = text.slice(start, tokens[0]?.start ?? end);
    const original = [...indentation].reduce((width, ch) => width + (ch === '\t' ? tabSize : 1), 0);
    const lineDepth = before - (tokens[0]?.text === '}' ? 1 : 0);
    // Each nesting level reserves its own `Unused ` prefix before the type.
    const typeColumn = lineDepth * (tabSize + UNUSED_WIDTH);
    lines.push({ start, end, tokens, original, typeColumn, columns: lineDepth * tabSize });
    start = end + 1;
  }
  return depth === 0 ? lines : undefined;
}

/** Align variable-block braces with the types of the surrounding declarations. */
function statementIndents(scan: ScannedDocument, lines: SourceLine[]): void {
  const { document, tokens } = scan;
  for (const dictionary of scan.structure.dictionaries) {
    for (const declaration of dictionary.declarations) {
      indent(declaration.start, declaration.endIndex);
    }
    for (const block of dictionary.blocks) {
      indent(tokens[block.openIndex]);
      if (block.closeIndex !== undefined) { indent(tokens[block.closeIndex], block.endIndex); }
    }
  }

  /** Reserve the `Unused ` prefix without counting it in the base indent of continuation lines. */
  function indent(first: KdicToken, endIndex?: number): void {
    const startLine = document.positionAt(first.start).line;
    const line = lines[startLine];
    const base = Math.max(0, line.typeColumn - UNUSED_WIDTH);
    const aligned = first === line.tokens[0] && first.text !== 'Unused';
    if (first === line.tokens[0]) { line.columns = aligned ? line.typeColumn : base; }
    if (endIndex === undefined) { return; }

    const end = tokens[endIndex]?.text === ';' ? endIndex : endIndex - 1;
    if (!tokens[end]) { return; }
    const lastLine = document.positionAt(tokens[end].start).line;
    const original = aligned && line.original >= line.typeColumn ? line.original - UNUSED_WIDTH : line.original;
    for (let i = startLine + 1; i <= lastLine; i++) {
      if (lines[i].tokens[0]?.kind !== 'comment') {
        lines[i].columns = base + Math.max(0, lines[i].original - original);
      }
    }
  }
}

/** Indents statements and separates full-line comment groups from the preceding declaration. */
function indentLines(scan: ScannedDocument, lines: SourceLine[]): string {
  const edits: Replacement[] = [];
  statementIndents(scan, lines);
  lines.forEach((line, i) => {
    const previous = lines[i - 1];
    const comment = isCommentOnly(line);
    const separate = line.typeColumn > 0 && comment && previous?.tokens.length && !isCommentOnly(previous);
    const blank = separate ? lineEnding(scan.text, line.start - 1) : '';
    const columns = comment ? line.typeColumn : line.columns;
    addLineReplacements(scan.text, line, blank + ' '.repeat(columns), edits);
  });
  return applyReplacements(scan.text, edits);
}

/** Whether the line contains only a KDIC `//` comment. */
function isCommentOnly(line: SourceLine): boolean {
  return line.tokens.length === 1 && line.tokens[0].kind === 'comment' && line.tokens[0].text.startsWith('//');
}

/** Use the line's own newline, or the preceding newline on the last line. */
function lineEnding(text: string, newline: number): string {
  const at = newline === -1 ? text.lastIndexOf('\n') : newline;
  return text[at - 1] === '\r' ? '\r\n' : '\n';
}

/** Walks input operands in source order. Only outer arguments wrap; all nested continuations align. */
class CallLayout {
  private readonly edits: Replacement[] = [];
  private shiftedLine = -1;
  private shift = 0;

  constructor(private readonly scan: ScannedDocument, private readonly width: number) {}

  /** No edit changes a token offset while another call is still being measured. */
  wrap(): string {
    for (const dictionary of this.scan.structure.dictionaries) {
      for (const derivation of dictionary.derivations) { this.wrapDerivation(derivation); }
    }
    return applyReplacements(this.scan.text, this.edits);
  }

  /** Do not guess boundaries for incomplete or generated Structure expressions. */
  private wrapDerivation({ owner, start, end }: Derivation): void {
    const { tokens } = this.scan;
    if (('type' in owner && owner.type.text === 'Structure') || tokens[end]?.text !== ';') { return; }
    while (tokens[start]?.text === '.') { start++; }
    const call = parseCall(tokens, start, end);
    if (!call || call.closeIndex !== end - 1) { return; }
    this.layout(call, tokens[end].end);
  }

  /** An outer break moves subsequent tokens on that source line, including the next nested call's anchor. */
  private column(offset: number): number {
    const { line, character } = this.scan.document.positionAt(offset);
    return character + (line === this.shiftedLine ? this.shift : 0);
  }

  /** Establish a call's final first-operand column before descending into its arguments. */
  private layout(call: RuleCall, statementEnd?: number): void {
    const { tokens } = this.scan;
    if (!call.args.length) { return; }
    const indent = this.column(tokens[call.args[0].start].start);
    for (const arg of call.args) {
      const separator = tokens[arg.start - 1];
      if (separator.text === ':' || arg.start === arg.end) { break; }
      const next = tokens[arg.start];
      const boundary = tokens[arg.end];
      const end = statementEnd && boundary.text === ',' ? boundary.end : statementEnd;
      this.placeOperand(separator, next, indent, end);
      const input = arg.kind === 'upper' ? arg.argument : arg;
      if (input.kind === 'call') { this.layout(input.call); }
    }
  }

  /** Greedily keep each operand through its comma if it fits. Never replace intervening comments. */
  private placeOperand(separator: KdicToken, next: KdicToken, indent: number, end?: number): void {
    const { text, document } = this.scan;
    const { line, character } = document.positionAt(next.start);
    const start = next.start - character;
    if (start > separator.end) {
      if (!/^[ \t]*$/.test(text.slice(start, next.start))) { return; }
      addReplacement(text, this.edits, { start, end: next.start, text: ' '.repeat(indent) });
    } else {
      if (!end || separator.text !== ',' || !/^[ \t]*$/.test(text.slice(separator.end, next.start))) { return; }
      const limit = Math.min(end, start + document.lineAt(line).text.length);
      if (this.column(limit) <= this.width) { return; }
      const ending = lineEnding(text, text.indexOf('\n', next.start));
      this.edits.push({ start: separator.end, end: next.start, text: ending + ' '.repeat(indent) });
    }
    this.shiftedLine = line;
    this.shift = indent - character;
  }
}

/** Adds edits for one line without changing its tokens or line ending. */
function addLineReplacements(text: string, line: SourceLine, indent: string, replacements: Replacement[]): void {
  const first = line.tokens[0];
  if (!first) {
    const contentEnd = text[line.end - 1] === '\r' ? line.end - 1 : line.end;
    if (line.start < contentEnd) { replacements.push({ start: line.start, end: contentEnd, text: '' }); }
    return;
  }

  addReplacement(text, replacements, { start: line.start, end: first.start, text: indent });
  let inMetadata = false;
  for (let index = 0; index < line.tokens.length; index++) {
    const token = line.tokens[index];
    const previous = line.tokens[index - 1];
    if (previous) {
      const gap = text.slice(previous.end, token.start);
      const spacing = spacingBetween(previous, token, inMetadata, gap);
      addReplacement(text, replacements, { start: previous.end, end: token.start, text: spacing });
    }
    if (token.kind === 'symbol' && token.text === '<') { inMetadata = true; }
    else if (token.kind === 'symbol' && token.text === '>') { inMetadata = false; }
  }

  const last = line.tokens[line.tokens.length - 1];
  const suffix = text.slice(last.end, line.end);
  const contentEnd = suffix.endsWith('\r') ? line.end - 1 : line.end;
  if (last.end < contentEnd && /^[^\S\r\n]*$/.test(text.slice(last.end, contentEnd))) {
    addReplacement(text, replacements, { start: last.end, end: contentEnd, text: '' });
  }
}

/** The single horizontal-space rule between two tokens. */
function spacingBetween(previous: KdicToken, next: KdicToken, inMetadata: boolean, existing: string): string {
  if (next.kind === 'comment') { return ' '; }
  if (previous.kind === 'comment') { return ''; }
  if (inMetadata) {
    if (previous.text === '<' || previous.text === '=' || next.text === '>' || next.text === '=') { return ''; }
    if (previous.text === ',') { return ' '; }
    if (next.text === ',') { return ''; }
    return existing ? ' ' : '';
  }

  if ([')', ']', ';', ',', '.', '>'].includes(next.text)) { return ''; }
  if (next.text === '(') { return ''; }
  if (['=', ':', '+', '{', '<', '['].includes(next.text)) { return ' '; }
  if (next.text === '}') { return previous.text === '{' ? '' : ' '; }
  if (['(', '[', '.'].includes(previous.text)) { return ''; }
  if ([',', ';', '=', ':', '+', '{', '}', '>'].includes(previous.text)) { return ' '; }
  if (isWord(previous) && isWord(next)) { return ' '; }
  if ((previous.text === ')' || previous.text === ']') && isWord(next)) { return ' '; }
  return existing ? ' ' : '';
}

/** Whether a token can be adjacent to another token that needs a separating space. */
function isWord(token: KdicToken): boolean {
  return token.kind !== 'symbol' && token.kind !== 'comment';
}

/** Replaces source whitespace only when it differs from the requested value. */
function addReplacement(text: string, replacements: Replacement[], edit: Replacement): void {
  if (text.slice(edit.start, edit.end) !== edit.text) { replacements.push(edit); }
}

/** Both phases emit ordered, disjoint edits. Each untouched slice is copied at most once per phase. */
function applyReplacements(text: string, replacements: Replacement[]): string {
  if (!replacements.length) { return text; }
  const pieces: string[] = [];
  let cursor = 0;
  for (const edit of replacements) {
    pieces.push(text.slice(cursor, edit.start), edit.text);
    cursor = edit.end;
  }
  pieces.push(text.slice(cursor));
  return pieces.join('');
}

/** Confirms that formatting left every token and comment unchanged. */
function sameTokens(before: readonly KdicToken[], after: readonly KdicToken[]): boolean {
  return before.length === after.length
    && before.every((token, index) => token.kind === after[index].kind && token.text === after[index].text);
}
