/**
 * The variables that can be proposed for a dictionary key or an operand in a rule call.
 *
 * Free of any VS Code dependency: functions take the text of the document and an offset.
 */
import { partialOperand } from './completion-context';
import { isNameToken, tokenName } from './kdic-lexer';
import type { RuleMaps } from './rule-maps';
import { operandSiteAt } from './validation/operand-site';
import { scanDocument } from './validation/scan-document';
import type { BlockTail, Declaration } from './validation/structure';

export interface OperandVariables {
  /** The variables that the operand can name, in the order of their declaration. */
  variables: Declaration[];
  /** The variable blocks that it can name as a whole, in the order of their declaration. */
  blocks: BlockTail[];
  /** The type the rule expects there, `any` when it is not known. */
  expected: string;
  /** How a message calls the dictionary that declares them. */
  label: string;
}

/**
 * The native categorical variables for a dictionary key at `offset`, or undefined outside a key list.
 * The header may be incomplete while being edited, so its tokens are checked independently of its validity.
 */
export function keyVariablesAt(text: string, offset: number): OperandVariables | undefined {
  const { tokens, structure } = scanDocument(text);
  const dictionary = structure.dictionaries.find(candidate =>
    candidate.header.keyword && candidate.header.name
    && candidate.header.name.end <= offset && offset <= tokens[candidate.openIndex].start);
  if (!dictionary) { return undefined; }
  const header = dictionary.headerTokens;
  const start = header.indexOf(dictionary.header.keyword!);
  const keyTokens = header.slice(start + 2);
  if (keyTokens[0]?.text !== '(' || keyTokens[0].end > offset) { return undefined; }

  const current = keyTokens.find(token => token.start < offset && token.end >= offset
    && (token.kind === 'identifier' || token.kind === 'quotedIdentifier'));
  const before = keyTokens.slice(1).filter(token => token.end <= offset && token !== current);
  for (let index = 0; index < before.length; index++) {
    if (index % 2 === 0 ? !isNameToken(before[index]) : before[index].text !== ',') { return undefined; }
  }
  if (before.length % 2 !== 0) { return undefined; }
  if (keyTokens.some(token => token.start < offset && token.end > offset && token !== current)) { return undefined; }

  const used = new Set(keyTokens.slice(1).filter(token => token !== current && isNameToken(token)).map(tokenName));
  return {
    variables: dictionary.declarations.filter(declaration =>
      declaration.type.text === 'Categorical' && declaration.equalsIndex === undefined && !used.has(declaration.nameText)
      && !dictionary.blocks.some(block => block.equalsIndex !== undefined && block.members.includes(declaration))),
    blocks: [],
    expected: 'Categorical',
    label: 'this dictionary',
  };
}

/**
 * The variables for the operand at `offset`, which is where the name typed so far ends: those of the
 * dictionary the rule resolves it in, as the validator does. Undefined when the position does not start
 * an operand of a call in a derivation, or its scope is not known, as for a rule that is not registered.
 * The whole text is read: callers keep it to a size where that is quick.
 */
export function operandVariablesAt(text: string, offset: number, rules: RuleMaps): OperandVariables | undefined {
  const partial = partialOperand(text.slice(Math.max(0, offset - 400), offset));
  const { tokens, structure } = scanDocument(text);

  const site = operandSiteAt(structure, tokens, rules, offset - partial.length, partial.dots);
  if (!site?.scope) { return undefined; }
  return {
    variables: [...site.scope.variables.values()].filter(declaration => declaration !== site.defined),
    blocks: [...site.scope.blocks.values()].filter(block => block !== site.defined),
    expected: site.expected,
    label: site.scope.label,
  };
}
