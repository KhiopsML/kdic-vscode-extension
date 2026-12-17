/** Reports source text left outside the headers, statements and metadata recognized by the scanner. */
import type { KdicToken } from '../kdic-lexer';
import { Severity, type DiagnosticCollector } from './diagnostics';
import type { ScannedDocument } from '../syntax/scan-document';

/** First token to resume at after each recognized construct. Never consume the next statement's first token. */
function recognizedRanges({ tokens, structure }: ScannedDocument): Map<KdicToken, number> {
  const ranges = new Map<KdicToken, number>();
  for (const dictionary of structure.dictionaries) {
    const { header, headerTokens, openIndex, closeIndex } = dictionary;
    if (header.valid && header.keyword) {
      const first = header.root ? headerTokens[headerTokens.indexOf(header.keyword) - 1] : header.keyword;
      ranges.set(first, openIndex + 1);
    }
    for (const { start, endIndex } of dictionary.declarations) {
      if (endIndex !== undefined) { ranges.set(start, endIndex); }
    }
    for (const block of dictionary.blocks) {
      if (block.closeIndex !== undefined && block.endIndex !== undefined) {
        ranges.set(tokens[block.closeIndex], block.endIndex);
      }
    }
    if (tokens[closeIndex + 1]?.text === ';') { ranges.set(tokens[closeIndex], closeIndex + 1); }
  }
  return ranges;
}

/** Last significant token on a line, excluding a following comment. */
function lastOnLine(scan: ScannedDocument, index: number, line: number): KdicToken {
  const { tokens, document } = scan;
  while (index + 1 < tokens.length && document.positionAt(tokens[index + 1].start).line === line) { index++; }
  return tokens[index];
}

/** Only unrecognized text needs a line check. A real declaration after `;` may span any number of lines. */
export function checkLineGrammar(scan: ScannedDocument, out: DiagnosticCollector): void {
  const { tokens, metadata, structure } = scan;
  const ranges = recognizedRanges(scan);
  let terminator: KdicToken | undefined;
  let reportedLine = -1;
  for (let index = 0; index < tokens.length; index++) {
    if (metadata.tokenIndices.has(index)) { continue; }
    const token = tokens[index];
    const next = ranges.get(token);
    if (next !== undefined) {
      index = next - 1;
      terminator = undefined;
      continue;
    }
    if (token.text === ';') { terminator = token; continue; }
    const previous = terminator;
    terminator = undefined;
    if (token.text === '{' || token.text === '}') { continue; }
    const start = scan.document.positionAt(token.start);
    const { line } = start;
    if (reportedLine === line) { continue; }
    reportedLine = line;
    const last = lastOnLine(scan, index, line);
    const end = scan.document.positionAt(last.end).character;
    const rejected = structure.rejected.has(token);
    if (previous && out.lineOf(previous.start) === line && !(rejected && last.text === ';')) {
      out.atLine(start, end,
        "Only metadata (<key>, <key=value>, <key=\"value\">) and // comments are allowed after ';'.");
    } else if (!rejected) {
      out.atLine(start, end, 'Line does not match kdic grammar. Use // for non-kdic content.', Severity.Warning);
    }
  }
}
