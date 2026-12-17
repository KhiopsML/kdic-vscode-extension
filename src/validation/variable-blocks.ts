/** Checks the members, keys, tail and default values of variable blocks regardless of layout. */
import type { KdicToken } from '../kdic-lexer';
import { decodeString } from '../kdic-syntax';
import type { DiagnosticCollector } from './diagnostics';
import { tagsAfter, type MetadataInfo, type MetadataTag } from '../syntax/metadata';
import type { VariableBlock, Structure } from '../syntax/structure';

/** The largest integer Khiops accepts as a `VarKey`. */
const MAX_VARKEY = 1_000_000_000;

/** The tags of what ends at `;` — a variable or the tail of a block — or none when it has no `;`. */
function tagsOf(endIndex: number | undefined, tokens: readonly KdicToken[], metadata: MetadataInfo): MetadataTag[] {
  return endIndex !== undefined && tokens[endIndex]?.text === ';' ? tagsAfter(metadata, endIndex) : [];
}

/**
 * Every variable of a block needs a `VarKey`, an integer between 1 and 1,000,000,000 or a non-empty
 * string, of the same kind in the whole block and not used twice. Khiops rejects the dictionary otherwise.
 * A `<VarKey>` without a value is left alone: Khiops reads it in ways that depend on its neighbours.
 */
function checkVarKeys(block: VariableBlock, tokens: readonly KdicToken[], metadata: MetadataInfo, out: DiagnosticCollector): void {
  let kind: 'integer' | 'string' | undefined;
  const owners = new Map<string, string>();

  for (const member of block.members) {
    const tag = tagsOf(member.endIndex, tokens, metadata).find(candidate => candidate.key.text === 'VarKey');
    if (!tag) {
      out.atToken(member.name, `Meta-data VarKey must be specified for variable '${member.nameText}' of a variable block.`);
      continue;
    }
    const value = tag.value;
    if (!value) { continue; }

    const current = value.kind === 'number' ? 'integer' : 'string';
    kind ??= current;
    if (current !== kind) {
      out.atToken(value, `Meta-data VarKey must be ${kind === 'integer' ? 'an integer' : 'a string'}, like the other keys of the block.`);
      continue;
    }

    const number = Number(value.text);
    const text = current === 'integer' ? String(number) : decodeString(value.text);
    if (current === 'integer' && !Number.isInteger(number)) {
      out.atToken(value, 'Meta-data VarKey must be an integer.');
    } else if (current === 'integer' && (number < 1 || number > MAX_VARKEY)) {
      out.atToken(value, `Meta-data VarKey must be between 1 and ${MAX_VARKEY.toLocaleString('en-US')}.`);
    } else if (current === 'string' && text === '') {
      out.atToken(value, 'Meta-data VarKey must not be empty.');
    } else if (owners.has(text)) {
      out.atToken(value, `Meta-data VarKey ${value.text} is already used by variable '${owners.get(text)}' of the block.`);
    } else {
      owners.set(text, member.nameText);
    }
  }
}

/**
 * The default value of a block of `Numerical` variables is a number, `DefaultNumericalValue`; that of a block of
 * `Categorical` variables is a string, `DefaultCategoricalValue`. Each is rejected on the other kind of block.
 * Blocks of other or mixed types are not checked.
 */
function checkBlockDefaults(block: VariableBlock, tokens: readonly KdicToken[], metadata: MetadataInfo, out: DiagnosticCollector): void {
  const types = new Set(block.members.map(member => member.type.text));
  const type = types.size === 1 ? [...types][0] : undefined;
  if (type !== 'Numerical' && type !== 'Categorical') { return; }

  for (const tag of tagsOf(block.endIndex, tokens, metadata)) {
    const key = tag.key.text;
    const wrongBlock = (key === 'DefaultNumericalValue' && type === 'Categorical')
      || (key === 'DefaultCategoricalValue' && type === 'Numerical');
    if (wrongBlock) {
      out.atToken(tag.key, `Meta-data '${key}' does not apply to a block of '${type}' variables.`);
    } else if (key === 'DefaultNumericalValue' && tag.value?.kind !== 'number') {
      out.atToken(tag.value ?? tag.key, "Meta-data 'DefaultNumericalValue' needs a numerical value.");
    } else if (key === 'DefaultCategoricalValue' && tag.value?.kind === 'number') {
      out.atToken(tag.value, "Meta-data 'DefaultCategoricalValue' needs a string value.");
    }
  }
}

/** Member types agree with the first member; only the whole block can have a derivation. */
function checkMembers(block: VariableBlock, tokens: readonly KdicToken[], out: DiagnosticCollector): void {
  for (const { type, equalsIndex } of block.members) {
    if (!['Numerical', 'Categorical', 'Table'].includes(type.text)) {
      out.atToken(type, 'Variable block members must be Numerical, Categorical, or Table.');
    } else if (type.text !== block.members[0].type.text) {
      out.atToken(type, 'Variable block members must all have the same type.');
    }
    if (equalsIndex !== undefined) {
      out.atToken(tokens[equalsIndex], 'Variable block members cannot be derived individually.');
    }
  }
}

/** A closed block needs `Name ;` or `Name = expression ;`, even across line breaks. */
function checkTail(block: VariableBlock, tokens: readonly KdicToken[], out: DiagnosticCollector): void {
  const { closeIndex, name, endIndex, equalsIndex } = block;
  if (closeIndex === undefined) { return; }
  if (!name || endIndex === undefined || tokens[endIndex]?.text !== ';' || (equalsIndex ?? endIndex) !== closeIndex + 2
    || (equalsIndex !== undefined && endIndex === equalsIndex + 1)) {
    out.atToken(tokens[closeIndex], "Variable block must have a name and ';' after its closing brace.");
  }
}

/** Checks all variable blocks, even when the tail is not yet named. */
export function checkVariableBlocks(
  structure: Structure, tokens: readonly KdicToken[], metadata: MetadataInfo, out: DiagnosticCollector,
): void {
  for (const dictionary of structure.dictionaries) {
    for (const block of dictionary.blocks) {
      checkVarKeys(block, tokens, metadata, out);
      checkBlockDefaults(block, tokens, metadata, out);
      checkMembers(block, tokens, out);
      checkTail(block, tokens, out);
    }
  }
}
