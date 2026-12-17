/**
 * VS Code language features that need no validation: completion, hover, and formatting.
 */
import * as vscode from 'vscode';
import { fileHasLoneCarriageReturn } from './carriage-returns';
import {
  analyzeCompletionPrefix, declaredTypeOnLine, expectedOperandType, hashWordBeforeCursor, isAfterRelationalTypeParens,
  isInMetadataKey, isInsideDictionaryBlock, partialOperand,
} from './completion-context';
import { DERIVATION_RULES, type DerivationRule } from './derivation-rules';
import { formatKdic } from './kdic-formatter';
import { tokenName, tokenizeKdic } from './kdic-lexer';
import { encodeIdentifier, FORMAT_METADATA_KEYS } from './kdic-syntax';
import { scanDocument } from './validation/scan-document';
import { dictionariesByName } from './validation/structure';
import { keyVariablesAt, operandVariablesAt, type OperandVariables } from './operand-completion';
import { isConcreteType, RULE_MAPS } from './rule-maps';
import {
  ADVANCED_TYPES, KEYWORDS, METADATA_KEYS, MISSING_VALUE, NATIVE_TYPES, type LanguageEntry,
} from './language-data';

const UNUSED_KEYWORD = KEYWORDS.find(keyword => keyword.label === 'Unused')!;

/**
 * Beyond this many characters, a completion that reads the whole document is too slow (about 100 ms at
 * 3 MB, over a second at 45 MB): such a document, nearly always a generated model, is only completed
 * from the line.
 */
const MAX_ANALYZED_CHARS = 1_000_000;

/** Builds a completion item that shows the entry's documentation and, if any, expands to its snippet. */
function entryItem(entry: LanguageEntry, kind: vscode.CompletionItemKind): vscode.CompletionItem {
  const item = new vscode.CompletionItem(entry.label, kind);
  item.detail = entry.detail;
  item.documentation = new vscode.MarkdownString(entry.documentation);
  if (entry.insertText) { item.insertText = new vscode.SnippetString(entry.insertText); }
  return item;
}

/** Builds a completion item for a derivation rule: its signature, documentation and a `Rule($0)` snippet. */
function ruleItem(rule: DerivationRule): vscode.CompletionItem {
  const item = new vscode.CompletionItem(rule.label, vscode.CompletionItemKind.Function);
  item.detail = `${rule.returnType} · ${rule.detail}`;
  item.documentation = new vscode.MarkdownString(`\`\`\`\n${rule.signature}\n\`\`\`\n\n${rule.documentation}`);
  item.insertText = new vscode.SnippetString(`${rule.label}($0)`);
  return item;
}

/**
 * The metadata keys that set a date or time format. When the line declares a variable
 * of one of those types, its own key comes first and is preselected.
 */
function metadataKeyItems(linePrefix: string): vscode.CompletionItem[] {
  const declaredType = declaredTypeOnLine(linePrefix);
  const ownKey = declaredType && FORMAT_METADATA_KEYS[declaredType];
  return METADATA_KEYS.map(entry => {
    const item = entryItem(entry, vscode.CompletionItemKind.Property);
    item.sortText = `${entry.label === ownKey ? 0 : 1}${entry.label}`;
    item.preselect = entry.label === ownKey;
    return item;
  });
}

/** `#Missing`, replacing the `#word` already typed before the cursor, if any (`#` is not part of a word). */
function missingValueItem(position: vscode.Position, typed: string): vscode.CompletionItem {
  const item = entryItem(MISSING_VALUE, vscode.CompletionItemKind.Constant);
  if (typed) { item.range = new vscode.Range(new vscode.Position(position.line, position.character - typed.length), position); }
  return item;
}

/** The number of characters of a document, which is known without copying its text. */
function documentLength(document: vscode.TextDocument): number {
  const last = document.lineCount - 1;
  return document.offsetAt(new vscode.Position(last, document.lineAt(last).text.length));
}

/** The dictionaries of the file, for the operand of `Entity(` and `Table(`. */
function dictionaryNameItems(document: vscode.TextDocument): vscode.CompletionItem[] {
  return [...dictionariesByName(scanDocument(document).structure).keys()].map(name => {
    const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Class);
    item.detail = 'dictionary name';
    item.documentation = new vscode.MarkdownString(`Referenced dictionary: **${name}**`);
    return item;
  });
}

/**
 * The variables and variable blocks compatible with the expected operand type. Names needing backquotes are
 * inserted with them, replacing an opening backquote and the closing one VS Code added, if present.
 */
function variableItems(found: OperandVariables, typedWord: string, position: vscode.Position, next: string): vscode.CompletionItem[] {
  const start = new vscode.Position(position.line, position.character - typedWord.length);
  const range = typedWord.startsWith('`')
    ? new vscode.Range(start, new vscode.Position(position.line, position.character + (next === '`' ? 1 : 0)))
    : undefined;

  const makeItem = (name: string, detail: string, what: string): vscode.CompletionItem => {
    const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Variable);
    item.detail = detail;
    item.documentation = new vscode.MarkdownString(`${what} of ${found.label}.`);
    const written = encodeIdentifier(name);
    if (written !== name) {
      item.insertText = written;
      item.filterText = written;
    }
    if (range) { item.range = range; }
    return item;
  };

  const variables = found.variables
    .filter(declaration => found.expected === 'any' || declaration.type.text === found.expected)
    .map(declaration => {
      const target = declaration.relationTarget ? `(${tokenName(declaration.relationTarget)})` : '';
      return makeItem(declaration.nameText, `${declaration.type.text}${target}`, 'Variable');
    });
  const blockType = /^Block\((.+)\)$/.exec(found.expected)?.[1];
  const blocks = found.blocks.filter(block => found.expected === 'any' || (blockType !== undefined
    && (block.members.length === 0 || block.members.some(member => member.type.text === blockType))));
  return [...variables, ...blocks.map(block => makeItem(block.nameText, 'Block', 'Variable block'))];
}

/** Nested rules with a known incompatible return type cannot be operands of this type. */
function ruleFitsOperand(rule: DerivationRule, expected: string | undefined): boolean {
  if (expected === undefined) { return true; }
  if (RULE_MAPS.disallowAsOperand.has(rule.label)) { return false; }
  if (rule.returnType === 'any' || RULE_MAPS.unverifiedRules.has(rule.label)) { return true; }
  const required = expected.startsWith('Block(') ? 'Structure' : expected;
  return (!isConcreteType(required) && required !== 'Structure') || rule.returnType.split('|').includes(required);
}

/** What to suggest at `position`, depending on where in the file the cursor is. */
function provideCompletionItems(document: vscode.TextDocument, position: vscode.Position): vscode.CompletionItem[] {
  const line = document.lineAt(position).text;
  const linePrefix = line.substring(0, position.character);
  const { inComment, inDerivation } = analyzeCompletionPrefix(linePrefix);
  if (inComment) { return []; }

  const analyzed = documentLength(document) <= MAX_ANALYZED_CHARS;

  // Right after `Entity(` or `Table(`: the dictionaries of this file.
  if (isAfterRelationalTypeParens(linePrefix)) { return analyzed ? dictionaryNameItems(document) : []; }

  const textBeforeCursor = analyzed ? document.getText(new vscode.Range(new vscode.Position(0, 0), position)) : '';
  const insideDictionary = !analyzed || isInsideDictionaryBlock(textBeforeCursor);

  // A dictionary header's key fields name its native categorical variables, not keywords or rules.
  if (!insideDictionary && textBeforeCursor.includes('(')) {
    if (tokenizeKdic(linePrefix).some(token => token.kind === 'comment')) { return []; }
    const found = keyVariablesAt(document.getText(), document.offsetAt(position));
    if (found) { return variableItems(found, partialOperand(linePrefix).word, position, line[position.character]); }
  }

  // On the key of a metadata tag: the format keys, which only variables of a dictionary can carry.
  if (isInMetadataKey(linePrefix)) { return insideDictionary ? metadataKeyItems(linePrefix) : []; }

  // Where an operand starts in a call of a known rule: the type it expects is known.
  const operandType = analyzed && insideDictionary ? expectedOperandType(textBeforeCursor, RULE_MAPS.paramTypes) : undefined;
  if (operandType === null) { return []; }
  const typed = partialOperand(linePrefix);
  // A dot anywhere else is a decimal point or text, which asks for nothing.
  if (/\.\s*$/.test(linePrefix) && operandType === undefined) { return []; }

  // Where a rule expects a Numerical operand, `#Missing` is possible. Once `#` is typed, nothing else is.
  const missingAllowed = operandType === 'Numerical' && typed.dots === 0;
  const hashWord = hashWordBeforeCursor(linePrefix);
  if (hashWord !== undefined) { return missingAllowed ? [missingValueItem(position, hashWord)] : []; }

  // Outside any dictionary: the keywords that start one.
  if (!insideDictionary) {
    return KEYWORDS.map(keyword => entryItem(keyword, vscode.CompletionItemKind.Keyword));
  }

  // Inside a dictionary: declaration keywords and types, unless the cursor is already in a derivation.
  const items: vscode.CompletionItem[] = [];
  if (!inDerivation && operandType === undefined) {
    items.push(entryItem(UNUSED_KEYWORD, vscode.CompletionItemKind.Keyword));
    for (const type of [...NATIVE_TYPES, ...ADVANCED_TYPES]) {
      items.push(entryItem(type, vscode.CompletionItemKind.TypeParameter));
    }
  }
  // Outside an operand, all rules are offered; inside one, omit known incompatible results.
  items.push(...DERIVATION_RULES.filter(rule => ruleFitsOperand(rule, operandType)).map(ruleItem));
  if (missingAllowed) { items.push(missingValueItem(position, '')); }

  // The variables of the scope the operand is in, which the rule resolves as the validator does.
  const found = operandType === undefined ? undefined : operandVariablesAt(document.getText(), document.offsetAt(position), RULE_MAPS);
  if (found) { items.push(...variableItems(found, typed.word, position, line[position.character])); }
  return items;
}

/** Returns the document edit for KDIC formatting, or none when the source cannot be changed safely. */
async function provideFormattingEdits(
  document: vscode.TextDocument, options: vscode.FormattingOptions,
): Promise<vscode.TextEdit[]> {
  if (await fileHasLoneCarriageReturn(document.uri)) { return []; }

  const text = document.getText();
  const maxLineLength = vscode.workspace.getConfiguration('kdic', document.uri)
    .get<number>('formatting.maxLineLength', 120);
  const formatted = formatKdic(text, { tabSize: options.tabSize, maxLineLength });
  if (formatted === undefined || formatted === text) { return []; }

  const range = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
  return [vscode.TextEdit.replace(range, formatted)];
}

/** Hover documentation of a keyword, type or rule, by name. Earlier entries win over later ones. */
function buildHoverIndex(): Map<string, LanguageEntry | DerivationRule> {
  const index = new Map<string, LanguageEntry | DerivationRule>();
  for (const entry of [...KEYWORDS, ...NATIVE_TYPES, ...ADVANCED_TYPES, ...DERIVATION_RULES]) {
    if (!index.has(entry.label)) { index.set(entry.label, entry); }
  }
  return index;
}

/** Registers the completion, hover, and formatting providers for `.kdic` documents. */
export function registerLanguageFeatures(context: vscode.ExtensionContext): void {
  const hoverIndex = buildHoverIndex();

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      { language: 'kdic' },
      { provideCompletionItems },
      '(', ',', ' ', '\t', '<', '#', '.', // trigger characters
    ),
    vscode.languages.registerHoverProvider({ language: 'kdic' }, {
      provideHover(document, position) {
        const range = document.getWordRangeAtPosition(position, /[A-Za-z_][A-Za-z0-9_]*/);
        const entry = range && hoverIndex.get(document.getText(range));
        if (!range || !entry) { return undefined; }

        const content = new vscode.MarkdownString();
        if ('signature' in entry) { content.appendCodeblock(entry.signature, 'kdic'); }
        content.appendMarkdown(entry.documentation);
        return new vscode.Hover(content, range);
      },
    }),
    vscode.languages.registerDocumentFormattingEditProvider({ language: 'kdic' }, {
      provideDocumentFormattingEdits: provideFormattingEdits,
    }),
  );
}
