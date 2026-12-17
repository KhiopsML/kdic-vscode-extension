/**
 * What is known of the operand being typed in a rule call: the type the rule expects and the scope its variables
 * are in. It reads the open calls up to the operand, as the rule-call checks read closed ones.
 */
import type { RuleMaps } from '../rule-maps';
import {
  createScopeContext, describeArgument, describeCall, dictionaryScope, mappedOutputScope, operandScope,
  targetDictionaryScope, type CallDescription, type Scope,
} from './call-scopes';
import { isSymbol, parseCall, type Argument, type RuleCall } from '../syntax/call-tree';
import type { ScannedDocument } from '../syntax/scan-document';
import type { VariableBlock, Declaration } from '../syntax/structure';

/** What is known of an operand being typed. */
export interface OperandSite {
  kind: 'input' | 'output' | 'exhausted';
  position: number;
  /** The type the rule expects there, `any` when it is not known. */
  expected: string;
  /** Where the variables the operand can name are declared, when that is known. */
  scope: Scope | undefined;
  /** The variable or block whose derivation is being written, which that derivation cannot use. */
  defined?: Declaration | VariableBlock;
}

/** The call that an argument leaves open, with the number of dots it is written behind. */
function openCallOf(argument: Argument | undefined): { call: RuleCall; dots: number } | undefined {
  if (argument?.kind === 'call' && argument.call.open) { return { call: argument.call, dots: 0 }; }
  if (argument?.kind === 'upper' && argument.argument.kind === 'call' && argument.argument.call.open) {
    return { call: argument.argument.call, dots: argument.dots.length };
  }
  return undefined;
}

/**
 * Where the operand that starts at `operandStart` stands: the type the rule expects there and the scope
 * its variables are in, with `dots` dots of the scope operator in front of it. Undefined unless it starts
 * an operand or a mapped output in a variable or block derivation. The call is read up
 * to the operand, whether or not it is closed after it.
 */
export function operandSiteAt(
  { structure, tokens }: ScannedDocument, rules: RuleMaps, operandStart: number, dots: number,
): OperandSite | undefined {
  let limit = tokens.findIndex(token => token.end > operandStart);
  // A token that straddles the operand start, such as a string the cursor is in, makes it no operand.
  if (limit !== -1 && tokens[limit].start < operandStart) { return undefined; }
  if (limit === -1) { limit = tokens.length; }
  const last = tokens[limit - 1];
  if (!isSymbol(last, '(') && !isSymbol(last, ',') && !isSymbol(last, ':')) { return undefined; }

  const dictionary = structure.dictionaries.find(candidate =>
    candidate.openIndex < limit && candidate.closeIndex >= limit);
  const derivation = dictionary?.derivations.find(({ start, end }) => start < limit && limit <= end);
  if (!dictionary || !derivation) { return undefined; }
  const root = parseCall(tokens, derivation.start, limit, { allowOpen: true, outputRules: rules.outputTypes });
  if (!root?.open) { return undefined; }

  const context = createScopeContext(structure, rules);
  const top = dictionaryScope(dictionary, context);
  const defined = derivation.owner;
  // After a `:`, what is typed is a target name, written in the target dictionary of the variable.
  if (root.outputSeparator) {
    const target = dots === 0 && 'type' in defined ? targetDictionaryScope(defined, context, top) : undefined;
    const position = root.outputNames?.length ?? 0;
    const scope = target && mappedOutputScope(root, position, target, context);
    return { kind: 'output', position, expected: 'any', scope, defined };
  }

  const description = innermostCall(describeCall(root, top, top, context));
  const { call } = description;
  const types = rules.paramTypes.get(call.rule.text);
  if (!types || last.text === ':' || (last.text === ',' && !call.separators.includes(limit - 1))) { return undefined; }
  const position = call.args.length;
  if (!types.includes('...') && position >= types.length) {
    return { kind: 'exhausted', position, expected: 'any', scope: undefined, defined };
  }
  const argument = describeArgument(description, position);
  return { kind: 'input', position, expected: argument.expected, scope: operandScope(argument, dots), defined };
}

/** Descend through unfinished calls, resolving each nested call in its enclosing operand's scope. */
function innermostCall(description: CallDescription): CallDescription {
  for (;;) {
    const { call, context } = description;
    const open = openCallOf(call.args[call.args.length - 1]);
    if (!open) { return description; }
    const argument = describeArgument(description, call.args.length - 1);
    description = describeCall(open.call, operandScope(argument, open.dots), argument.anchor, context);
  }
}
