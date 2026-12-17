/** Checks of each dictionary taken alone: its name, the names of its variables and blocks, its keys and the targets of its relations. */
import { isNameToken, tokenName } from '../kdic-lexer';
import type { DiagnosticCollector } from './diagnostics';
import { dictionariesByName, isNamedBlock, type Dictionary, type DictionaryHeader, type Structure } from '../syntax/structure';

const MAX_NAME_LENGTH = 128;

/** Everything the checks of one dictionary share. */
interface DictionaryScope {
  dictionary: Dictionary;
  header: DictionaryHeader;
}

/** Checks names, key fields and relation targets against actual headers, including later ones. */
export function checkDictionaries(structure: Structure, out: DiagnosticCollector): void {
  const knownDictionaries = dictionariesByName(structure);
  const declared = new Set<string>();
  for (const dictionary of structure.dictionaries) {
    const { header } = dictionary;
    const scope: DictionaryScope = { dictionary, header };

    checkDictionaryName(scope, declared, out);
    checkNameLengths(scope, out);
    checkDuplicateNames(scope, out);
    if (header.valid) { checkKeys(scope, out); }
    checkRelationTargets(scope, knownDictionaries, out);
  }
}

/** A name may not start or end with a space (it can still hold some, between backquotes). */
const hasEdgeSpace = (text: string): boolean => text.startsWith(' ') || text.endsWith(' ');

/** A dictionary name is declared once, and does not start or end with a space. */
function checkDictionaryName({ header }: DictionaryScope, declared: Set<string>, out: DiagnosticCollector): void {
  if (!isNameToken(header.name)) { return; }
  const name = tokenName(header.name);
  if (declared.has(name)) { out.atToken(header.name, `Dictionary '${name}' is declared more than once.`); }
  declared.add(name);
  if (hasEdgeSpace(name)) { out.atToken(header.name, `Dictionary name '${name}' must not start or end with a space.`); }
}

/**
 * Variables and variable blocks share the names of their dictionary, case included, and each name is used once:
 * the second use is the error. A declaration with a word after its name is already reported, and left out.
 */
function checkDuplicateNames({ dictionary }: DictionaryScope, out: DiagnosticCollector): void {
  const blocks = dictionary.blocks.filter(isNamedBlock);
  const names = [
    ...dictionary.declarations.filter(({ wordAfterName }) => !wordAfterName).map(({ name, nameText }) => ({ name, nameText, block: false })),
    ...blocks.map(({ name, nameText }) => ({ name, nameText, block: true })),
  ].sort((a, b) => a.name.start - b.name.start);

  const usedByBlock = new Map<string, boolean>();
  for (const { name, nameText, block } of names) {
    const previous = usedByBlock.get(nameText);
    if (previous === undefined) {
      usedByBlock.set(nameText, block);
      continue;
    }
    out.atToken(name, `${block ? 'Variable block' : 'Variable'} name '${nameText}' is already used by ${previous ? 'a variable block' : 'a variable'}.`);
  }
  for (const { name, nameText } of blocks) {
    if (hasEdgeSpace(nameText)) { out.atToken(name, `Variable block name '${nameText}' must not start or end with a space.`); }
  }
}

/** Apply the native length limit to decoded names, not their escaped source spelling. */
function checkNameLengths({ dictionary, header }: DictionaryScope, out: DiagnosticCollector): void {
  for (const { name, nameText } of dictionary.declarations) {
    if (nameText.length > MAX_NAME_LENGTH) {
      out.atToken(name, `Variable name '${nameText}' exceeds the 128-character limit.`);
    }
  }
  if (isNameToken(header.name) && tokenName(header.name).length > MAX_NAME_LENGTH) {
    out.atToken(header.name, `Dictionary name '${tokenName(header.name)}' exceeds the 128-character limit.`);
  }
}

/** Key fields must be declared in the dictionary, `Categorical`, and not derived. */
function checkKeys({ dictionary, header }: DictionaryScope, out: DiagnosticCollector): void {
  for (const key of header.keys) {
    const keyName = tokenName(key);
    const declaration = dictionary.declarations.find(candidate => candidate.nameText === keyName);
    if (!declaration) {
      out.atToken(key, `Key field '${keyName}' is not declared in this dictionary.`);
      continue;
    }
    if (declaration.type.text !== 'Categorical') {
      out.atToken(declaration.type,
        `Key field '${keyName}' must be 'Categorical' but is declared as '${declaration.type.text}'.`);
    }
    if (declaration.equalsIndex !== undefined) {
      out.atToken(declaration.type, `Key field '${keyName}' must not be derived from a rule.`);
    }
  }
}

/** `Table(X)` and `Entity(X)` must name a dictionary declared in the file, whose name has no space at its ends. */
function checkRelationTargets(
  { dictionary }: DictionaryScope, knownDictionaries: ReadonlyMap<string, Dictionary[]>, out: DiagnosticCollector,
): void {
  for (const { relationTarget } of dictionary.declarations) {
    if (!relationTarget) { continue; }
    const target = tokenName(relationTarget);
    if (hasEdgeSpace(target)) { out.atToken(relationTarget, `Referenced dictionary name '${target}' must not start or end with a space.`); }
    if (!knownDictionaries.has(target)) { out.atToken(relationTarget, `Dictionary '${target}' is not declared in this file.`); }
  }
}
