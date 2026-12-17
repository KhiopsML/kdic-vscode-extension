/** Line-local editing facts, also available when the document is too large for structural completion. */
import { tokenizeKdic } from './kdic-lexer';
import { isKdicType } from './kdic-syntax';

/** Completion triggers outside quoted text. A partial `#Missing` is not a comment. */
export interface CompletionPrefix {
  inComment: boolean;
  inDerivation: boolean;
  metadataKey: boolean;
  relation: boolean;
  hashWord?: string;
  declaredType?: string;
}

/** Tokenize just the prefix: a quote or `#Missing` may be only partly typed at the cursor. */
export function analyzeCompletionPrefix(prefix: string): CompletionPrefix {
  const tokens = tokenizeKdic(prefix);
  const last = tokens[tokens.length - 1];
  const previous = tokens[tokens.length - 2];
  const hashWord = last?.end === prefix.length && /^#[A-Za-z]*$/.test(last.text) ? last.text : undefined;
  const type = tokens[tokens[0]?.text === 'Unused' ? 1 : 0]?.text;
  return {
    inComment: last?.kind === 'comment' && hashWord === undefined,
    inDerivation: tokens.some((token, i) => token.text === '='
      && !(tokens[i - 2]?.text === '<' && tokens[i - 1]?.kind === 'identifier')),
    metadataKey: last?.end === prefix.length && (last.text === '<'
      || (last.kind === 'identifier' && previous?.text === '<' && previous.end === last.start)),
    relation: last?.text === '(' && (previous?.text === 'Table' || previous?.text === 'Entity'),
    hashWord,
    declaredType: type && isKdicType(type) ? type : undefined,
  };
}

/** Dots following a number or a completed name do not start a scope operator. */
const PARTIAL_OPERAND_AT_END = /(?<![A-Za-z0-9_"`)])(\.*)[ \t]*(`(?:[^`\n]|``)*|#?[A-Za-z_][A-Za-z0-9_]*)?$/;

/** Number of prefix characters to exclude from the call parse, and the part to replace on insertion. */
export function partialOperand(prefix: string): { length: number; dots: number; word: string } {
  const match = PARTIAL_OPERAND_AT_END.exec(prefix.slice(-300));
  return { length: match?.[0].length ?? 0, dots: match?.[1].length ?? 0, word: match?.[2] ?? '' };
}
