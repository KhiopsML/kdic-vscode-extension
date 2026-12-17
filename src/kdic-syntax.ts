/**
 * Low-level building blocks of the KDIC format, shared by the lexer, the
 * validator, the Khiops output parser and the completion provider.
 *
 * Everything here is free of any VS Code dependency.
 */

/**
 * Variable types. The order matters: when used in a regex alternation, longer
 * names must come first (`TimestampTZ` before `Timestamp`, `TextList` before `Text`).
 */
export const KDIC_TYPES = [
  'Categorical', 'Numerical', 'TextList', 'Text',
  'Date', 'TimestampTZ', 'Timestamp', 'Time',
  'Table', 'Entity', 'Structure',
] as const;

/** Regex alternation of all variable types, to embed in a larger pattern. */
export const TYPE_ALTERNATION = KDIC_TYPES.join('|');

/** Whether `text` names a variable type. */
export function isKdicType(text: string): boolean {
  return (KDIC_TYPES as readonly string[]).includes(text);
}

/** The metadata key that gives the external format of each date or time type. Khiops accepts it on that type only. */
export const FORMAT_METADATA_KEYS: Readonly<Record<string, string>> = {
  Date: 'DateFormat',
  Time: 'TimeFormat',
  Timestamp: 'TimestampFormat',
  TimestampTZ: 'TimestampTZFormat',
};

/** Returns the name denoted by an identifier: backticks removed and `` `` `` unescaped. */
export function decodeIdentifier(raw: string): string {
  return raw.startsWith('`') ? raw.slice(1, -1).replace(/``/g, '`') : raw;
}

/** Returns the text of a closed string constant: quotes removed and `""` unescaped. */
export function decodeString(raw: string): string {
  return raw.slice(1, -1).replace(/""/g, '"');
}

/** Writes a name as a dictionary file needs it: as it is when it is plain, else between backticks with each one doubled. */
export function encodeIdentifier(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `\`${name.replace(/`/g, '``')}\``;
}
