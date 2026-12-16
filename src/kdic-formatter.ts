/**
 * Lossless whitespace formatting for KDIC documents, independent of VS Code.
 */
import { tokenizeKdic, type KdicToken } from './kdic-lexer';
import { isKdicType } from './kdic-syntax';
import { scanDocument } from './validation/scan-document';
import type { Declaration } from './validation/structure';

/** Indentation settings supplied by VS Code's formatting request. */
export interface KdicFormattingOptions {
  tabSize: number;
  maxLineLength?: number;
}

interface SourceLine {
  start: number;
  end: number;
  tokens: KdicToken[];
}

interface Replacement {
  start: number;
  end: number;
  text: string;
}

interface StatementIndent {
  columns: number;
  depth: number;
}

interface OperandBreak {
  start: number;
  end: number;
  indent: string;
  statementEnd: number;
}

interface DerivationLayout {
  breaks: OperandBreak[];
  continuations: Replacement[];
}

interface OperandGroup {
  open: string;
  indent?: string;
  outputs: boolean;
}

/** Formats indentation and horizontal spacing, or returns undefined when changing text is unsafe. */
export function formatKdic(text: string, options: KdicFormattingOptions): string | undefined {
  if (/\r(?!\n)/.test(text)) { return undefined; }

  const tokens = tokenizeKdic(text);
  const lines = linesOf(text, tokens);
  const depths = braceDepths(lines);
  if (!depths) { return undefined; }

  const tabSize = Math.max(1, Math.floor(options.tabSize));
  const replacements: Replacement[] = [];
  let statement: StatementIndent | undefined;
  let parentheses = 0;
  let brackets = 0;
  let previousEndsWithEquals = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const code = line.tokens.filter(token => token.kind !== 'comment');
    const first = code[0];
    const startsClose = first?.kind === 'symbol' && first.text === '}';
    const startsDeclaration = first?.text === 'Unused' || (first !== undefined && isKdicType(first.text));
    const continuation = statement !== undefined && !startsClose && !startsDeclaration
      && (parentheses > 0 || brackets > 0 || previousEndsWithEquals) ? statement : undefined;
    const sourceIndent = indentationColumns(text, line, tabSize);
    const depth = continuation?.depth ?? depths[index];
    const extraIndent = continuation ? Math.max(0, sourceIndent - continuation.columns) : 0;
    const alignType = !continuation && depth > 0 && first?.kind === 'identifier' && isKdicType(first.text);
    const indent = ' '.repeat(depth * tabSize + extraIndent + (alignType ? 7 : 0));
    const blankLine = needsCommentSeparator(lines, depths, index) ? lineEndingBefore(text, line) : '';

    addLineReplacements(text, line, blankLine + indent, replacements);

    if (code.length === 0) { continue; }
    if (!continuation) {
      // Exclude the type-alignment padding when comparing continuation indentation on the next pass.
      const padding = alignType && sourceIndent >= depth * tabSize + 7 ? 7 : 0;
      statement = { columns: sourceIndent - padding, depth: depths[index] };
    }
    previousEndsWithEquals = false;

    for (let tokenIndex = 0; tokenIndex < code.length; tokenIndex++) {
      const token = code[tokenIndex];
      if (token.kind !== 'symbol') { continue; }

      if (token.text === '(') { parentheses++; }
      else if (token.text === ')') { parentheses = Math.max(0, parentheses - 1); }
      else if (token.text === '[') { brackets++; }
      else if (token.text === ']') { brackets = Math.max(0, brackets - 1); }
      else if (token.text === '{') {
        statement = undefined;
        previousEndsWithEquals = false;
      } else if (token.text === '}') {
        parentheses = 0;
        brackets = 0;
        statement = code[tokenIndex + 1] ? { columns: sourceIndent, depth: depths[index] } : undefined;
        previousEndsWithEquals = false;
      } else if (token.text === ';' && parentheses === 0 && brackets === 0) {
        statement = undefined;
        previousEndsWithEquals = false;
      }
    }

    /** Whether a full-line comment group inside a block needs a blank line before it. */
    function needsCommentSeparator(lines: readonly SourceLine[], depths: readonly number[], index: number): boolean {
      const line = lines[index];
      if (depths[index] === 0 || !isCommentOnly(line) || index === 0) { return false; }
      const previous = lines[index - 1];
      return previous.tokens.length > 0 && !isCommentOnly(previous);
    }

    /** Whether the line contains only a KDIC `//` comment. */
    function isCommentOnly(line: SourceLine): boolean {
      return line.tokens.length === 1 && line.tokens[0].kind === 'comment' && line.tokens[0].text.startsWith('//');
    }

    /** The line ending immediately before a line. */
    function lineEndingBefore(text: string, line: SourceLine): string {
      return text.slice(line.start - 2, line.start) === '\r\n' ? '\r\n' : '\n';
    }

    const last = code[code.length - 1];
    if (statement && last.text === '=') { previousEndsWithEquals = true; }
  }

  const spaced = applyReplacements(text, replacements);
  const formatted = wrapDerivations(spaced, options.maxLineLength ?? 120);
  return sameTokens(tokens, tokenizeKdic(formatted)) ? formatted : undefined;
}

/** Wraps non-Structure derivations and aligns their continuation operands. */
function wrapDerivations(text: string, maxLineLength: number): string {
  let current = text;
  while (true) {
    const result = wrapDerivationPass(current, maxLineLength);
    if (!result.retry) { return result.text; }
    current = result.text;
  }
}

/** Aligns existing continuations before selecting operand breaks. */
function wrapDerivationPass(
  text: string, maxLineLength: number,
): { text: string; retry: boolean } {
  const { document, tokens, structure } = scanDocument(text);
  const byLine = new Map<number, OperandBreak[]>();
  const continuations: Replacement[] = [];
  for (const dictionary of structure.dictionaries) {
    for (const declaration of dictionary.declarations) {
      const layout = operandLayout(text, tokens, declaration);
      if (!layout) { continue; }
      continuations.push(...layout.continuations);
      for (const candidate of layout.breaks) {
        const line = document.positionAt(candidate.start).line;
        const breaks = byLine.get(line) ?? [];
        breaks.push(candidate);
        byLine.set(line, breaks);
      }
    }
  }

  const aligned = applyReplacements(text, continuations);
  if (aligned !== text) { return { text: aligned, retry: true }; }

  const replacements: Replacement[] = [];
  for (const [line, candidates] of byLine) {
    const first = document.positionAt(candidates[0].start);
    const lineStart = candidates[0].start - first.character;
    const lineEnd = lineStart + document.lineAt(line).text.length;
    const ending = text.slice(lineEnd, lineEnd + 2) === '\r\n'
      || (lineEnd === text.length && text.slice(lineStart - 2, lineStart) === '\r\n') ? '\r\n' : '\n';
    const statementEnd = Math.min(lineEnd, candidates[candidates.length - 1].statementEnd);
    for (const candidate of breaksForLine(candidates, { start: lineStart, end: statementEnd }, maxLineLength)) {
      replacements.push({ start: candidate.start, end: candidate.end, text: ending + candidate.indent });
    }
  }
  return { text: applyReplacements(text, replacements), retry: false };
}

/** Returns safe separators and existing continuation indentation for a complete derivation. */
function operandLayout(
  text: string, tokens: readonly KdicToken[], declaration: Declaration,
): DerivationLayout | undefined {
  const { equalsIndex, endIndex } = declaration;
  if (declaration.type.text === 'Structure' || equalsIndex === undefined || endIndex === undefined
      || tokens[endIndex]?.text !== ';') { return undefined; }
  let ruleIndex = equalsIndex + 1;
  while (tokens[ruleIndex]?.text === '.') { ruleIndex++; }
  if (tokens[ruleIndex]?.kind !== 'identifier' || tokens[ruleIndex + 1]?.text !== '('
      || tokens[endIndex - 1]?.text !== ')') { return undefined; }

  const layout: DerivationLayout = { breaks: [], continuations: [] };
  const groups: OperandGroup[] = [];
  for (let index = ruleIndex + 1; index < endIndex; index++) {
    const token = tokens[index];
    if (token.closed === false) { return undefined; }
    if (token.kind !== 'symbol') { continue; }
    if (token.text === '(' || token.text === '[') {
      const next = tokens[index + 1];
      const isCall = token.text === '(' && tokens[index - 1]?.kind === 'identifier';
      const indent = isCall ? ' '.repeat(next.start - text.lastIndexOf('\n', next.start - 1) - 1) : undefined;
      groups.push({ open: token.text, indent, outputs: false });
    } else if (token.text === ')' || token.text === ']') {
      if (groups.pop()?.open !== (token.text === ')' ? '(' : '[')) { return undefined; }
      if (groups.length === 0 && index !== endIndex - 1) { return undefined; }
    }
    const group = groups[groups.length - 1];
    if (group && token.text === ':') { group.outputs = true; }
    if (group?.indent !== undefined && !group.outputs && (token.text === '(' || token.text === ',')) {
      const next = tokens[index + 1];
      if (next && ![',', ':', ')', ']'].includes(next.text)) {
        addOperandBoundary(text, token, next, {
          indent: group.indent, layout, wrap: groups.length === 1, statementEnd: tokens[endIndex].end,
        });
      }
    }
  }
  return groups.length === 0 ? layout : undefined;
}

/** Records a same-line separator or the indentation of an existing continuation operand. */
function addOperandBoundary(
  text: string, token: KdicToken, next: KdicToken,
  context: { indent: string; layout: DerivationLayout; wrap: boolean; statementEnd: number },
): void {
  const gap = text.slice(token.end, next.start);
  if (context.wrap && token.text === ',' && /^[^\S\r\n]*$/.test(gap)) {
    context.layout.breaks.push({
      start: token.end, end: next.start, indent: context.indent, statementEnd: context.statementEnd,
    });
  } else {
    const lineStart = text.lastIndexOf('\n', next.start - 1) + 1;
    if (lineStart > token.end && /^[^\S\r\n]*$/.test(text.slice(lineStart, next.start))) {
      context.layout.continuations.push({ start: lineStart, end: next.start, text: context.indent });
    }
  }
}

/** Selects operand boundaries on one line, greedily choosing the last one that fits. */
function breaksForLine(
  candidates: readonly OperandBreak[], line: { start: number; end: number }, maxLineLength: number,
): OperandBreak[] {
  const selected: OperandBreak[] = [];
  let next = 0;
  let start = line.start;
  let indent = 0;
  while (next < candidates.length && indent + line.end - start > maxLineLength) {
    let chosen = next;
    while (chosen + 1 < candidates.length
        && indent + candidates[chosen + 1].start - start <= maxLineLength) { chosen++; }
    const candidate = candidates[chosen];
    selected.push(candidate);
    start = candidate.end;
    indent = candidate.indent.length;
    next = chosen + 1;
  }
  return selected;
}

/** Splits source lines while assigning each line its original tokens and offsets. */
function linesOf(text: string, tokens: readonly KdicToken[]): SourceLine[] {
  const lines: SourceLine[] = [];
  let tokenIndex = 0;
  let start = 0;

  while (true) {
    const newline = text.indexOf('\n', start);
    const end = newline === -1 ? text.length : newline;
    const lineTokens: KdicToken[] = [];
    while (tokenIndex < tokens.length && tokens[tokenIndex].start < end) {
      lineTokens.push(tokens[tokenIndex++]);
    }
    lines.push({ start, end, tokens: lineTokens });
    if (newline === -1) { return lines; }
    start = newline + 1;
  }
}

/** The indentation depth before each line, or undefined when braces are unbalanced. */
function braceDepths(lines: readonly SourceLine[]): number[] | undefined {
  const depths: number[] = [];
  let depth = 0;

  for (const line of lines) {
    const code = line.tokens.filter(token => token.kind !== 'comment');
    const first = code[0];
    const lineDepth = first?.kind === 'symbol' && first.text === '}' ? depth - 1 : depth;
    if (lineDepth < 0) { return undefined; }
    depths.push(lineDepth);

    for (const token of code) {
      if (token.kind !== 'symbol') { continue; }
      if (token.text === '{') { depth++; }
      else if (token.text === '}') {
        depth--;
        if (depth < 0) { return undefined; }
      }
    }
  }
  return depth === 0 ? depths : undefined;
}

/** Adds edits for one line without changing its tokens or line ending. */
function addLineReplacements(text: string, line: SourceLine, indent: string, replacements: Replacement[]): void {
  const first = line.tokens[0];
  if (!first) {
    const contentEnd = text[line.end - 1] === '\r' ? line.end - 1 : line.end;
    if (line.start < contentEnd) { replacements.push({ start: line.start, end: contentEnd, text: '' }); }
    return;
  }

  addReplacement(text, line.start, first.start, indent, replacements);
  let inMetadata = false;
  for (let index = 0; index < line.tokens.length; index++) {
    const token = line.tokens[index];
    const previous = line.tokens[index - 1];
    if (previous) {
      const gap = text.slice(previous.end, token.start);
      const spacing = spacingBetween(previous, token, inMetadata, gap);
      addReplacement(text, previous.end, token.start, spacing, replacements);
    }
    if (token.kind === 'symbol' && token.text === '<') { inMetadata = true; }
    else if (token.kind === 'symbol' && token.text === '>') { inMetadata = false; }
  }

  const last = line.tokens[line.tokens.length - 1];
  const suffix = text.slice(last.end, line.end);
  const contentEnd = suffix.endsWith('\r') ? line.end - 1 : line.end;
  if (last.end < contentEnd && /^[^\S\r\n]*$/.test(text.slice(last.end, contentEnd))) {
    addReplacement(text, last.end, contentEnd, '', replacements);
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
function addReplacement(
  text: string, start: number, end: number, replacement: string, replacements: Replacement[],
): void {
  if (text.slice(start, end) !== replacement) { replacements.push({ start, end, text: replacement }); }
}

/** The visual indentation width before a line's first token. */
function indentationColumns(text: string, line: SourceLine, tabSize: number): number {
  const first = line.tokens[0]?.start ?? line.end;
  const prefix = text.slice(line.start, first).match(/^[^\S\r\n]*/)?.[0] ?? '';
  return [...prefix].reduce((columns, character) => columns + (character === '\t' ? tabSize : 1), 0);
}

/** Applies non-overlapping whitespace edits from the end of the document. */
function applyReplacements(text: string, replacements: Replacement[]): string {
  replacements.sort((left, right) => right.start - left.start);
  let result = text;
  for (const replacement of replacements) {
    result = result.slice(0, replacement.start) + replacement.text + result.slice(replacement.end);
  }
  return result;
}

/** Confirms that formatting left every token and comment unchanged. */
function sameTokens(before: readonly KdicToken[], after: readonly KdicToken[]): boolean {
  return before.length === after.length
    && before.every((token, index) => token.kind === after[index].kind && token.text === after[index].text);
}
