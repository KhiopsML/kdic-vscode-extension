/** What the checks of `validation/` report to and the diagnostics they produce. */
import type { KdicToken } from '../kdic-lexer';
import type { KdicDocument } from '../kdic-text-document';

/** Diagnostic severity — mirrors vscode.DiagnosticSeverity values. */
export const enum Severity { Error = 0, Warning = 1 }

/** A plain diagnostic with no VS Code dependency. Columns are zero-based and the range is on one line. */
export interface KdicDiagnostic {
  line: number;
  col: number;
  endCol: number;
  severity: Severity;
  message: string;
}

/** Accumulates diagnostics, converting source offsets to line/column positions. */
export class DiagnosticCollector {
  readonly diagnostics: KdicDiagnostic[] = [];

  constructor(readonly document: KdicDocument) {}

  /** Reports `length` characters starting at a source offset. */
  at(offset: number, length: number, message: string, severity: Severity = Severity.Error): void {
    const { line, character } = this.document.positionAt(offset);
    this.diagnostics.push({ line, col: character, endCol: character + length, severity, message });
  }

  /** Reports a whole token. */
  atToken(token: KdicToken, message: string, severity: Severity = Severity.Error): void {
    this.at(token.start, token.text.length, message, severity);
  }

  /** Reports a column range of a line. */
  atLine(start: { line: number; character: number }, endCol: number, message: string, severity: Severity = Severity.Error): void {
    this.diagnostics.push({ line: start.line, col: start.character, endCol, severity, message });
  }

  /** Zero-based line of a source offset. */
  lineOf(offset: number): number {
    return this.document.positionAt(offset).line;
  }
}
