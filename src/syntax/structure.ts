/**
 * The structure of a document, built by one walk over its tokens: its dictionaries (header, declarations,
 * variable blocks) and their boundaries in the significant-token list.
 */
import { isNameToken, tokenName, type KdicToken } from '../kdic-lexer';
import { isKdicType } from '../kdic-syntax';
import type { KdicDocument } from '../kdic-text-document';
import type { SyntaxIssue } from './scan-document';
import type { MetadataInfo } from './metadata';

/** A variable declaration: `[Unused] Type[(Target)] name [[key]] [= rule(...)] ;`. */
export interface Declaration {
  /** First token of the declaration: `Unused` or the type. */
  start: KdicToken;
  type: KdicToken;
  name: KdicToken;
  /** Name without backticks. */
  nameText: string;
  /** Index of the name in the token list. */
  nameIndex: number;
  /** `X` of a `Table(X)` or `Entity(X)` type. */
  relationTarget?: KdicToken;
  /** The key of an external entity, `Entity(X) name [key, …]`, one token per key, as `[a, f(b)]` has two; undefined when the name has no brackets. */
  joinKeys?: KdicToken[];
  /** Whether the variable is declared inside a variable block. */
  inBlock: boolean;
  /** The word written after the name where `;` is expected, which makes the declaration malformed. */
  wordAfterName?: KdicToken;
  /** Index of the `=` of the derivation, if any. */
  equalsIndex?: number;
  /** Index of the terminating `;`, or of the token that ended the declaration when `;` is missing. */
  endIndex?: number;
}

/** A variable block, retained even before the `} Name [= rule] ;` tail is complete. */
export interface VariableBlock {
  openIndex: number;
  closeIndex?: number;
  name?: KdicToken;
  nameText?: string;
  /** The variables declared inside the block. */
  members: Declaration[];
  /** Index of the `=` of the derivation, if any. */
  equalsIndex?: number;
  /** Index of `;`, or the exclusive boundary of a tail whose terminator is missing. */
  endIndex?: number;
}

/** Only named blocks can participate in name resolution. */
export type BlockTail = VariableBlock & { name: KdicToken; nameText: string };

/** Whether the token immediately following the closing brace names the block. */
export function isNamedBlock(block: VariableBlock): block is BlockTail {
  return block.name !== undefined;
}

/** The parsed `Root Dictionary Name (key, …)` header of a dictionary. */
export interface DictionaryHeader {
  /** The `Dictionary` keyword token, when present. */
  keyword?: KdicToken;
  name?: KdicToken;
  keys: KdicToken[];
  /** Whether the keyword is preceded by `Root`. */
  root: boolean;
  /** Whether the header is exactly `[…] Dictionary Name [(key, …)]`. */
  valid: boolean;
}

/** Significant tokens `[start, end)` after an assignment, in a variable or a block. */
export interface Derivation {
  owner: Declaration | VariableBlock;
  start: number;
  end: number;
}

/** A top-level `{ … }` block together with the header that precedes it. */
export interface Dictionary {
  /** Non-metadata tokens since the previous dictionary: `Root Dictionary Name (keys)`. */
  headerTokens: KdicToken[];
  header: DictionaryHeader;
  /** Index of the opening `{`. */
  openIndex: number;
  /** Index of the closing `}`, or the token count when the block is never closed. */
  closeIndex: number;
  /** Every declaration of the block, including those of nested variable blocks. */
  declarations: Declaration[];
  /** Variable blocks in source order, including incomplete ones. */
  blocks: VariableBlock[];
  /** Assignments in source order, excluding metadata and external keys. */
  derivations: Derivation[];
}

/** What the token scan learns about the document's overall shape. */
export interface Structure {
  dictionaries: Dictionary[];
  /** Statement starts already rejected for an invalid type or name, not unknown source text. */
  rejected: Set<KdicToken>;
}

/** The dictionaries of the file by name, in document order: a name declared twice has several. */
export function dictionariesByName(structure: Structure): Map<string, Dictionary[]> {
  const byName = new Map<string, Dictionary[]>();
  for (const dictionary of structure.dictionaries) {
    const name = dictionary.header.name;
    if (!isNameToken(name)) { continue; }
    const key = tokenName(name);
    const previous = byName.get(key);
    if (previous) { previous.push(dictionary); }
    else { byName.set(key, [dictionary]); }
  }
  return byName;
}

/** Parses a header; anything before `Dictionary` (such as `Root` or a previous `;`) is ignored. */
function parseHeader(tokens: readonly KdicToken[]): DictionaryHeader {
  const keywordIndex = tokens.findIndex(token => token.text === 'Dictionary');
  const keyword = keywordIndex >= 0 ? tokens[keywordIndex] : undefined;
  const name = keyword ? tokens[keywordIndex + 1] : undefined;
  const keys: KdicToken[] = [];
  let valid = isNameToken(name);

  // Optional key list: `( name , name , … )`, alternating key and comma.
  let next = keywordIndex + 2;
  if (valid && tokens[next]?.text === '(') {
    next++;
    let expectKey = true;
    while (next < tokens.length && tokens[next].text !== ')') {
      const token = tokens[next++];
      if (expectKey && isNameToken(token)) { keys.push(token); }
      else if (expectKey || token.text !== ',') { valid = false; }
      expectKey = !expectKey;
    }
    if (expectKey || tokens[next]?.text !== ')') { valid = false; }
    else { next++; }
  }
  if (next !== tokens.length) { valid = false; }
  return { keyword, name, keys, root: keywordIndex > 0 && tokens[keywordIndex - 1].text === 'Root', valid };
}

/**
 * Index of the token following `[Unused] Type [( … )]` when a declaration
 * head starts at `index`, or -1 when it does not.
 */
function declarationHeadEnd(tokens: readonly KdicToken[], index: number): number {
  let offset = index;
  if (tokens[offset]?.text === 'Unused') { offset++; }
  if (!tokens[offset] || !isKdicType(tokens[offset].text)) { return -1; }
  offset++;
  if (tokens[offset]?.text === '(') {
    let depth = 1;
    offset++;
    while (offset < tokens.length && depth > 0) {
      if (tokens[offset].text === '(') { depth++; }
      else if (tokens[offset].text === ')') { depth--; }
      offset++;
    }
  }
  return offset;
}

const isNameLike = (token: KdicToken | undefined): boolean =>
  token?.kind === 'identifier' || token?.kind === 'quotedIdentifier';

/** The dictionary named in `Table(X)` / `Entity(X)` when the type token at `typeIndex` is followed by `( X )`. */
function relationTargetAt(tokens: readonly KdicToken[], typeIndex: number): KdicToken | undefined {
  const isRelation = tokens[typeIndex].text === 'Table' || tokens[typeIndex].text === 'Entity';
  const [open, target, close] = tokens.slice(typeIndex + 1, typeIndex + 4);
  return isRelation && open?.text === '(' && isNameToken(target) && close?.text === ')' ? target : undefined;
}

/** The keys of an external entity, `[k1, f(k2)]` written at `index`: the first token of each key; undefined when there is no bracket there. */
function joinKeysAt(tokens: readonly KdicToken[], index: number): KdicToken[] | undefined {
  if (tokens[index]?.text !== '[') { return undefined; }
  const keys: KdicToken[] = [];
  let depth = 0;
  let startsKey = true;
  for (let next = index + 1; next < tokens.length; next++) {
    const token = tokens[next];
    if (depth === 0 && (token.text === ']' || token.text === ';')) { break; }
    if (depth === 0 && token.text === ',') { startsKey = true; continue; }
    if (startsKey) { keys.push(token); startsKey = false; }
    if (token.text === '(') { depth++; } else if (token.text === ')') { depth--; }
  }
  return keys;
}

/**
 * A statement of a dictionary starts with a type, or with `Unused` and then a type. Khiops rejects any other word
 * there: a keyword that is misspelled (`Categorial`, `Unuset`, `numerical`), a word before the type (`Foo Numerical x;`)
 * or after `Unused`. `Root` and `Dictionary` are left to the checks of the braces, as they mean a missing `}`.
 */
function checkStatementStart(tokens: readonly KdicToken[], index: number, issues: SyntaxIssue[]): KdicToken | undefined {
  const token = tokens[index];
  if (!isNameLike(token) || token.text === 'Root' || token.text === 'Dictionary') { return undefined; }

  const afterUnused = token.text === 'Unused';
  const word = afterUnused ? tokens[index + 1] : token;
  if (!isNameLike(word) || isKdicType(word!.text)) { return undefined; }
  const reason = afterUnused ? "'Unused' must be followed by one" : "a declaration starts with 'Unused' or a type";
  issues.push({ start: word.start, end: word.end, message: `'${tokenName(word)}' is not a type: ${reason}.` });
  return word;
}

/** Whether the name written right after a type cannot be a valid variable name. */
function isInvalidVariableName(name: KdicToken, next: KdicToken | undefined): boolean {
  const decoded = tokenName(name);
  const touchesNext = next !== undefined && next.start === name.end;
  const badFollowingSymbol = touchesNext && next.kind === 'symbol' && ![';', '=', '[', '}'].includes(next.text);
  const badFollowingNumber = touchesNext && (next.kind === 'number' || next.kind === 'missing');
  return name.closed === false || decoded.length === 0 || decoded.trim() !== decoded
    || badFollowingSymbol || badFollowingNumber;
}

/**
 * The word that follows a variable name where `;` or `=` is expected (`Categorical bad name;`), unless it starts the
 * next declaration. Khiops takes any word, keywords included, as the name, and objects to the one after it.
 */
function wordAfterName(next: KdicToken | undefined): KdicToken | undefined {
  return isNameLike(next) && next!.text !== 'Unused' && !isKdicType(next!.text) ? next : undefined;
}

/**
 * Walks the significant tokens once and builds the document's structure: dictionaries, their declarations,
 * the variable blocks, and the token ranges they cover.
 *
 * It follows the braces (a dictionary is at depth 1, a variable block at depth 2) and, inside them, the
 * statements: a declaration is `[Unused] Type name [= rule] ;`. Along the way it reports a missing `;`
 * after a declaration or after a dictionary's closing brace, and invalid variable names.
 */
class StructureScanner {
  private readonly structure: Structure = { dictionaries: [], rejected: new Set() };

  private braceDepth = 0;
  /** Open `(` / `[` of the current statement: separators inside them do not end a declaration. */
  private groupDepth = 0;
  /** The dictionary being read, between its `{` and its `}`. */
  private dictionary: Dictionary | undefined;
  /** Index of the first token after the previous dictionary: where the next header starts. */
  private headerStart = 0;
  /** Whether the next token starts a statement: right after a `{` or a `;` that ends one. */
  private statementStart = false;
  /** The declaration being read, until its `;` or the start of the next declaration. */
  private pending: Declaration | undefined;

  /** Kept from the opening brace through the terminator of the block's tail. */
  private block: VariableBlock | undefined;

  constructor(
    private readonly tokens: readonly KdicToken[],
    private readonly metadata: MetadataInfo,
    private readonly document: KdicDocument,
    private readonly issues: SyntaxIssue[],
  ) {}

  /** Records syntax issues in source order, even for the last unfinished declaration. */
  scan(): Structure {
    for (let index = 0; index < this.tokens.length; index++) {
      if (!this.metadata.tokenIndices.has(index)) { this.visit(index); }
    }
    this.endWithoutSemicolon(this.tokens.length);
    this.endBlockTail(this.tokens.length);
    return this.structure;
  }

  /** Source line of a token in the current revision. */
  private lineOf(token: KdicToken): number {
    return this.document.positionAt(token.start).line;
  }

  /** Updates the state with the token at `index`. */
  private visit(index: number): void {
    const token = this.tokens[index];
    if (this.groupDepth && this.dictionary && token.kind === 'identifier') { this.recoverStatement(index); }
    const symbol = token.kind === 'symbol' ? token.text : undefined;
    if (symbol && this.visitBracket(symbol, index)) { return; }

    // Outside a dictionary, or inside the parentheses of a call or key list: nothing starts or ends here.
    if (this.groupDepth > 0 || this.braceDepth === 0) { return; }

    if (symbol === '=') { this.visitEquals(index); }
    else if (symbol === ';') { this.visitSemicolon(index); }
    else if (this.block?.closeIndex !== undefined) { this.visitBlockTail(index); }
    else { this.visitStatementToken(index); }
  }

  /** A newline alone cannot end an open call. A complete declaration head or new header can. */
  private recoverStatement(index: number): void {
    const { tokens } = this;
    if (this.braceDepth !== 1 || (!this.pending && !this.block)) { return; }
    const keyword = index + (tokens[index].text === 'Root' ? 1 : 0);
    const header = tokens[keyword]?.text === 'Dictionary' && isNameToken(tokens[keyword + 1])
      && ['{', '('].includes(tokens[keyword + 2]?.text);
    if (!header) {
      const name = declarationHeadEnd(tokens, index);
      if (name < 0 || !isNameToken(tokens[name]) || ![';', '=', '['].includes(tokens[name + 1]?.text)) { return; }
    }
    this.endWithoutSemicolon(index);
    this.endBlockTail(index);
    this.groupDepth = 0;
    this.statementStart = true;
    if (header) {
      this.dictionary!.closeIndex = index;
      this.dictionary = undefined;
      this.braceDepth = 0;
      this.headerStart = index;
    }
  }

  /** Handles a bracket; false for any other symbol. */
  private visitBracket(symbol: string, index: number): boolean {
    switch (symbol) {
      case '(': case '[': this.groupDepth++; return true;
      case ')': case ']': this.groupDepth = Math.max(0, this.groupDepth - 1); return true;
      case '{': this.openBrace(index); return true;
      case '}': this.closeBrace(index); return true;
      default: return false;
    }
  }

  // ─────────────────────────── Braces ────────────────────────────────────────

  /** A `{` opens a dictionary (depth 1) or a variable block inside one (depth 2). */
  private openBrace(index: number): void {
    this.endBlockTail(index);
    this.endWithoutSemicolon(index);
    if (this.braceDepth === 0) { this.openDictionary(index); }
    this.braceDepth++;
    if (this.braceDepth === 2) {
      this.block = { openIndex: index, members: [] };
      this.dictionary!.blocks.push(this.block);
    }
    this.statementStart = true;
    this.groupDepth = 0;
  }

  /** Starts the dictionary whose `{` is at `openIndex`, with the header written since the previous dictionary. */
  private openDictionary(openIndex: number): void {
    const headerTokens: KdicToken[] = [];
    for (let index = this.headerStart; index < openIndex; index++) {
      if (!this.metadata.tokenIndices.has(index)) { headerTokens.push(this.tokens[index]); }
    }
    this.dictionary = {
      headerTokens, header: parseHeader(headerTokens),
      openIndex, closeIndex: this.tokens.length, declarations: [], blocks: [], derivations: [],
    };
    this.structure.dictionaries.push(this.dictionary);
  }

  /** A `}` ends the declaration being read, then the variable block (depth 2) or the dictionary (depth 1). */
  private closeBrace(index: number): void {
    this.endWithoutSemicolon(index);
    if (this.braceDepth === 1) {
      this.endBlockTail(index);
      this.closeDictionary(index);
    } else if (this.braceDepth === 2 && this.block) {
      this.block.closeIndex = index;
    }
    this.statementStart = false;
    this.braceDepth = Math.max(0, this.braceDepth - 1);
    this.groupDepth = 0;
  }

  /** The closing brace of a dictionary must be followed by `;`. */
  private closeDictionary(closeIndex: number): void {
    const next = this.tokens[closeIndex + 1];
    if (next?.text !== ';') {
      const { start, end } = this.tokens[closeIndex];
      this.issues.push({ start, end, message: "Missing ';' after closing brace of dictionary." });
    }
    this.dictionary!.closeIndex = closeIndex;
    this.dictionary = undefined;
    this.headerStart = closeIndex + 1;
  }

  // ─────────────────────────── Statements ────────────────────────────────────

  /** The `=` of a derivation: that of the declaration being read, or of a variable block's tail. */
  private visitEquals(index: number): void {
    if (this.pending) { this.pending.equalsIndex ??= index; }
    else if (this.block?.closeIndex !== undefined) { this.block.equalsIndex ??= index; }
  }

  /** Only the owner knows whether `=` starts a derivation; never infer one by searching the text. */
  private finish(owner: Declaration | VariableBlock, end: number): void {
    owner.endIndex = end;
    if (owner.equalsIndex !== undefined) {
      this.dictionary!.derivations.push({ owner, start: owner.equalsIndex + 1, end });
    }
  }

  /** A `;` ends the declaration being read, or a variable block's tail, and starts a new statement. */
  private visitSemicolon(index: number): void {
    if (this.pending) { this.finish(this.pending, index); }
    this.endBlockTail(index);
    this.pending = undefined;
    this.statementStart = true;
  }

  /** A terminator, a new statement or the end of the dictionary ends a closed block's tail. */
  private endBlockTail(index: number): void {
    if (this.block?.closeIndex === undefined) { return; }
    this.finish(this.block, index);
    this.block = undefined;
  }

  /** Do not take a derivation's rule or the next declaration for a missing block name. */
  private visitBlockTail(index: number): void {
    const block = this.block!;
    const token = this.tokens[index];
    if (block.equalsIndex !== undefined) { return; }
    const head = declarationHeadEnd(this.tokens, index);
    if (head >= 0 && isNameToken(this.tokens[head])) {
      this.endBlockTail(index);
      this.startDeclaration(index, head);
    } else if (index === block.closeIndex! + 1 && isNameToken(token)) {
      block.name = token;
      block.nameText = tokenName(token);
    }
  }

  /** Any other token of a dictionary: where a statement starts, a declaration may start. */
  private visitStatementToken(index: number): void {
    if (this.statementStart && !this.pending) {
      this.statementStart = false;
      const rejected = checkStatementStart(this.tokens, index, this.issues);
      if (rejected) { this.structure.rejected.add(this.tokens[index]); }
    }

    const nameIndex = declarationHeadEnd(this.tokens, index);
    if (nameIndex >= 0 && this.isDeclarationStart(index)) { this.startDeclaration(index, nameIndex); }
  }

  /**
   * Whether the declaration head found at `index` starts a declaration. It does not when it is part of the
   * pending declaration's own head, a value after `=`, the type after `Unused`, or follows a word on its line
   * without a declaration being pending.
   */
  private isDeclarationStart(index: number): boolean {
    const { pending } = this;
    if (pending && index <= pending.nameIndex) { return false; }
    const previous = this.tokens[index - 1];
    if (previous?.text === '=' || previous?.text === 'Unused') { return false; }
    return pending !== undefined || !isNameLike(previous) || this.lineOf(previous) !== this.lineOf(this.tokens[index]);
  }

  /** Starts the declaration whose head begins at `index` and whose name is at `nameIndex`. */
  private startDeclaration(index: number, nameIndex: number): void {
    const { tokens, issues } = this;
    const token = tokens[index];
    const name = tokens[nameIndex];
    if (!isNameLike(name)) {
      this.structure.rejected.add(token);
      issues.push({ start: name?.start ?? token.end, end: name?.end ?? token.end + 1, message: 'Invalid variable name.' });
      return;
    }
    this.endWithoutSemicolon(index); // a new declaration ends the previous one that lacks its `;`

    const typeIndex = index + (token.text === 'Unused' ? 1 : 0);
    const declaration: Declaration = {
      start: token, type: tokens[typeIndex], name, nameText: tokenName(name), nameIndex,
      relationTarget: relationTargetAt(tokens, typeIndex), joinKeys: joinKeysAt(tokens, nameIndex + 1), inBlock: this.braceDepth === 2,
      wordAfterName: wordAfterName(tokens[nameIndex + 1]),
    };
    this.pending = declaration;
    this.dictionary!.declarations.push(declaration);
    if (declaration.inBlock) { this.block!.members.push(declaration); }

    if (isInvalidVariableName(name, tokens[nameIndex + 1])) {
      issues.push({ start: name.start, end: name.end, message: 'Invalid variable name.' });
    } else if (declaration.wordAfterName) {
      const word = declaration.wordAfterName;
      issues.push({
        start: word.start, end: word.end,
        message: `Unexpected '${tokenName(word)}' after variable name '${declaration.nameText}': ';' expected. A name with spaces needs backquotes.`,
      });
    }
  }

  /** Records where a declaration lacking `;` stopped, without guessing whether editing is done. */
  private endWithoutSemicolon(endIndex: number): void {
    const { pending } = this;
    if (!pending) { return; }
    this.finish(pending, endIndex);
    this.issues.push({ start: pending.start.start, missingTerminator: true });
    this.pending = undefined;
  }
}

/** Builds the structure of the document from its tokens, reporting what is malformed in it. */
export function scanStructure(
  tokens: readonly KdicToken[],
  metadata: MetadataInfo,
  document: KdicDocument,
  issues: SyntaxIssue[],
): Structure {
  return new StructureScanner(tokens, metadata, document, issues).scan();
}
