/**
 * The parser of a rule call `rule(argument, …)` into a tree of arguments (variables, constants, nested
 * calls, operands behind the scope operator). A call of a rule that builds instances can end with target
 * names after a `:`. It can also read a call left open, as at the cursor while typing.
 */
import { isNameToken, type KdicToken } from '../kdic-lexer';

/** Deeper nesting is left unchecked, which keeps the recursion bounded on generated files. */
const MAX_NESTING = 100;

/** An argument of a rule call, by what it is. */
export type Argument =
  | VariableArgument
  | CallArgument
  | { kind: 'constant'; token: KdicToken }
  | UpperArgument
  // Anything else: left to Khiops.
  | { kind: 'other' };

/** A reference without a scope prefix. */
export interface VariableArgument { kind: 'variable'; token: KdicToken }
/** A nested rule used as an input. */
export interface CallArgument { kind: 'call'; call: RuleCall }

/** A variable or call written with the scope operator: `.name`, `..name`, `.rule(…)`. Each dot goes one scope up. */
export interface UpperArgument {
  kind: 'upper';
  dots: KdicToken[];
  argument: VariableArgument | CallArgument;
}

/** A call `rule(argument, …)` and its arguments. */
export interface RuleCall {
  rule: KdicToken;
  /** Half-open significant-token spans include leading dots and unclassified syntax. */
  args: (Argument & { start: number; end: number })[];
  /** Top-level commas and colons, including those between target names. */
  separators: number[];
  /** Target variable names after the `:` of an instance-building rule; undefined when there is no mapping. */
  outputNames?: KdicToken[];
  /** The `:` separating source operands from target variable names. */
  outputSeparator?: KdicToken;
  /** Index of the closing `)`. */
  closeIndex: number;
  /** The call is not closed: its tokens end where the text being parsed does, as while typing. */
  open?: boolean;
}

export const isSymbol = (token: KdicToken | undefined, text: string): boolean => token?.kind === 'symbol' && token.text === text;

/** Whether the token ends a statement, so that a call still open before it is not a call being written. */
const endsStatement = (token: KdicToken): boolean => token.kind === 'symbol' && [';', '{', '}'].includes(token.text);

/** The type of a constant, or undefined for another token (an unclosed string is reported elsewhere). */
export function constantType(token: KdicToken): string | undefined {
  if (token.kind === 'string') { return token.closed === false ? undefined : 'Categorical'; }
  return token.kind === 'number' || token.kind === 'missing' ? 'Numerical' : undefined;
}

/** Classifies the tokens `[start, end)` of an argument that is not a call. */
function parseLeaf(tokens: readonly KdicToken[], start: number, end: number): Argument {
  const token = tokens[start];
  if (end - start !== 1) { return { kind: 'other' }; }
  if (isNameToken(token)) { return { kind: 'variable', token }; }
  return constantType(token) ? { kind: 'constant', token } : { kind: 'other' };
}

/** What a parse reads and how: the tokens, where it stops, and which calls it may read as open or with target names. */
interface ParseState {
  tokens: readonly KdicToken[];
  limit: number;
  /** A call that runs into `limit` is read as open, with the arguments written so far, instead of failing. */
  allowOpen: boolean;
  /** Only the designated rules interpret a colon as a target mapping. */
  outputRules?: { has(rule: string): boolean };
}

/**
 * Parses the operand that starts at `start`, up to the `,` or `)` that ends it, whose index is `next`.
 * Returns undefined when the call is not closed before the end of the statement.
 */
function parseOperand(state: ParseState, start: number, depth: number): { argument: Argument; next: number } | undefined {
  const { tokens, limit } = state;
  if (start + 1 < limit && tokens[start]?.kind === 'identifier' && isSymbol(tokens[start + 1], '(')) {
    const call = parseCallAt(state, start, depth + 1);
    if (!call) { return undefined; }
    if (call.open) { return { argument: { kind: 'call', call }, next: limit }; }
    const next = call.closeIndex + 1;
    if (next === limit || isSymbol(tokens[next], ',') || isSymbol(tokens[next], ':') || isSymbol(tokens[next], ')')) {
      return { argument: { kind: 'call', call }, next };
    }
  }

  // A bracketed list or an unclassified expression may have separators of its own.
  const closers: string[] = [];
  for (let index = start; index < limit; index++) {
    const token = tokens[index];
    if (endsStatement(token)) { return undefined; }
    if (isSymbol(token, '(')) { closers.push(')'); }
    else if (isSymbol(token, '[')) { closers.push(']'); }
    else if (!closers.length && [')', ',', ':'].includes(token.text)) {
      return { argument: parseLeaf(tokens, start, index), next: index };
    } else if (isSymbol(token, ')') || isSymbol(token, ']')) {
      if (closers.pop() !== token.text) { return undefined; }
    }
  }
  return state.allowOpen && start < limit ? { argument: parseLeaf(tokens, start, limit), next: limit } : undefined;
}

/** Parses an argument: an operand, possibly behind the dots of the scope operator. */
function parseArgument(state: ParseState, start: number, depth: number): { argument: Argument; next: number } | undefined {
  const { tokens } = state;
  let dots = 0;
  while (start + dots < state.limit && isSymbol(tokens[start + dots], '.')) { dots++; }
  const parsed = parseOperand(state, start + dots, depth);
  if (!parsed || dots === 0) { return parsed; }

  const { argument } = parsed;
  if (argument.kind !== 'variable' && argument.kind !== 'call') { return { argument: { kind: 'other' }, next: parsed.next }; }
  return { argument: { kind: 'upper', dots: tokens.slice(start, start + dots), argument }, next: parsed.next };
}

/**
 * Reads the target names that follow the `:` at index `colon`, up to the `)` that closes the call. They are
 * names, not operands: `rule(a, b : x, y)` has two arguments and two target names.
 */
function parseOutputs(state: ParseState, call: RuleCall, colon: number): RuleCall | undefined {
  const { tokens, limit, allowOpen } = state;
  call.outputNames = [];
  call.outputSeparator = tokens[colon];
  call.separators.push(colon);
  let cursor = colon + 1;
  while (cursor < limit) {
    if (isSymbol(tokens[cursor], ')')) { return { ...call, closeIndex: cursor }; }
    const name = tokens[cursor];
    if (!isNameToken(name)) { return undefined; }
    call.outputNames.push(name);
    cursor++;
    if (cursor === limit) { break; }
    if (isSymbol(tokens[cursor], ')')) { return { ...call, closeIndex: cursor }; }
    if (!isSymbol(tokens[cursor], ',')) { return undefined; }
    call.separators.push(cursor);
    cursor++;
  }
  return allowOpen ? { ...call, open: true } : undefined;
}

/** Parses the call whose name is at `index`, followed by `(`: its arguments, then its target names if it has any. */
function parseCallAt(state: ParseState, index: number, depth: number): RuleCall | undefined {
  const { tokens, limit, allowOpen } = state;
  if (depth > MAX_NESTING || index + 1 >= limit || tokens[index]?.kind !== 'identifier'
    || !isSymbol(tokens[index + 1], '(')) { return undefined; }
  const rule = tokens[index];
  const hasOutputs = state.outputRules?.has(rule.text);
  const call: RuleCall = { rule, args: [], separators: [], closeIndex: limit };
  let cursor = index + 2;
  while (cursor < limit) {
    if (isSymbol(tokens[cursor], ')')) { return { ...call, closeIndex: cursor }; }
    if (hasOutputs && isSymbol(tokens[cursor], ':')) { return parseOutputs(state, call, cursor); }

    const parsed = parseArgument(state, cursor, depth);
    if (!parsed) { return undefined; }
    call.args.push({ ...parsed.argument, start: cursor, end: parsed.next });
    cursor = parsed.next;
    if (cursor === limit || isSymbol(tokens[cursor], ')')) { continue; }
    if (hasOutputs && isSymbol(tokens[cursor], ':')) { return parseOutputs(state, call, cursor); }
    call.separators.push(cursor++);
  }
  return allowOpen ? { ...call, open: true } : undefined;
}

/** How `parseCall` reads a call. */
export interface ParseOptions {
  /** Read a call that runs into the exclusive prefix boundary `limit` as open. */
  allowOpen?: boolean;
  /** Only the designated rules interpret a colon as a target mapping. */
  outputRules?: { has(rule: string): boolean };
}

/**
 * Parses the call whose name is at `index`, followed by `(`. Returns undefined when it is not closed,
 * unless `options.allowOpen` is set: the call is then returned as open, with the arguments written so far.
 */
export function parseCall(
  tokens: readonly KdicToken[], index: number, limit: number, options: ParseOptions = {},
): RuleCall | undefined {
  return parseCallAt({ tokens, limit, allowOpen: options.allowOpen ?? false, outputRules: options.outputRules }, index, 0);
}
