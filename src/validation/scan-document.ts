/**
 * Shared entry point for validation, completion, layout and native error locations. All offsets and
 * token indices belong to one revision; after a text edit scan again. Expressions are read on demand.
 * The scan records syntax issues, but only validation decides which to publish.
 */
import { tokenizeKdic, type KdicToken } from '../kdic-lexer';
import { KdicTextDocument } from '../kdic-text-document';
import type { KdicDocument } from './diagnostics';
import { scanMetadata, type MetadataInfo } from './metadata';
import { scanStructure, type Structure } from './structure';

/** A malformed source range or an unfinished declaration whose visibility depends on the editor. */
export type SyntaxIssue =
  | { start: number; end: number; message: string }
  | { start: number; missingTerminator: true };

/** Only `tokens` is indexed by metadata, declarations and calls. `allTokens` also retains comments. */
export interface ScannedDocument {
  document: KdicDocument;
  text: string;
  allTokens: KdicToken[];
  tokens: KdicToken[];
  metadata: MetadataInfo;
  structure: Structure;
  issues: SyntaxIssue[];
}

/** Reuses an existing line index; only callers with raw text need a plain document. */
export function scanDocument(source: string | KdicDocument): ScannedDocument {
  const document = typeof source === 'string' ? new KdicTextDocument(source) : source;
  const text = document.getText();
  const allTokens = tokenizeKdic(text);
  const tokens = allTokens.filter(token => token.kind !== 'comment');
  const issues: SyntaxIssue[] = [];
  const metadata = scanMetadata(tokens, document, issues);
  const structure = scanStructure(tokens, metadata, document, issues);
  return { document, text, allTokens, tokens, metadata, structure, issues };
}
