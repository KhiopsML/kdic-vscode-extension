/**
 * The variables that can be proposed for a dictionary key or an operand in a rule call.
 *
 * Both queries reuse the request's analysis. Neither reads the editor.
 */
import { isNameToken, tokenName } from './kdic-lexer';
import type { OperandSite } from './validation/operand-site';
import type { ScannedDocument } from './validation/scan-document';
import type { BlockTail, Declaration } from './validation/structure';

/** Names available to the provider before compatible-type filtering. */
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
export function keyVariablesAt({ tokens, structure }: ScannedDocument, offset: number): OperandVariables | undefined {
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

/** Output positions name target variables only. An unknown scope does not erase the site's expected type. */
export function operandVariables(site: OperandSite | undefined): OperandVariables | undefined {
  if (!site?.scope) { return undefined; }
  return {
    variables: [...site.scope.variables.values()].filter(declaration => declaration !== site.defined),
    blocks: site.kind === 'output' ? [] : [...site.scope.blocks.values()].filter(block => block !== site.defined),
    expected: site.expected,
    label: site.scope.label,
  };
}
