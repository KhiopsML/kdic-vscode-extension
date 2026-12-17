#!/usr/bin/env node
// Tests line-local completion context and partial operand detection.
'use strict';

const assert = require('assert');
const { analyzeCompletionPrefix, partialOperand } = require('../out/completion-context');
const { scanDocument } = require('../out/syntax/scan-document');
const { operandSiteAt } = require('../out/semantics/operand-site');
const { DERIVATION_RULES } = require('../out/derivation-rules');
const { RULE_MAPS } = require('../out/rule-maps');

// Lexical markers inside strings, quoted names and metadata must not change the cursor's comment/derivation state.
const cases = [
  ['"a//b= "', false, false],
  ['`a//b= `', false, false],
  ['"a""//b=', false, false],
  ['`a``//b=', false, false],
  ['"a""b" = ', false, true],
  ['`a``b` = ', false, true],
  ['"a"', false, false],
  ['`a`', false, false],
  ['<Meta="a > b // c = d">', false, false],
  ['"<Meta=x>"', false, false],
  ['<Meta=value> = ', false, true],
  ['= <Meta=value>', false, true],
  ['<Meta=a//comment>', true, false],
  ['"//" // comment =', true, false],
  ['`//` // comment =', true, false],
  ['= // comment', true, true],
];

for (const [prefix, inComment, inDerivation] of cases) {
  const result = analyzeCompletionPrefix(prefix);
  assert.deepStrictEqual([result.inComment, result.inDerivation], [inComment, inDerivation], prefix);
}

// Metadata completion starts only while a tag key is being typed, never in its value or a comment.
const metadataKeyCases = [
  ['<', true],
  ['Date d ; <', true],
  ['Date d ; <Dat', true],
  ['Date d ; <DateFormat="x"> <', true],
  ['Date d ; <DateFormat', true],
  ['Date d ; <DateFormat=', false],
  ['Date d ; <DateFormat="x">', false],
  ['Date d ; <1', false],
  ['Date d ; // <', false],
  ['Categorical c = Concat("<', false],
  ['Categorical c = Concat("a <D', false],
  ['Categorical `a <D', false],
  ['Date d ;', false],
];
for (const [prefix, expected] of metadataKeyCases) {
  assert.strictEqual(analyzeCompletionPrefix(prefix).metadataKey, expected, prefix);
}

const declaredTypeCases = [
  ['Date d ; <', 'Date'],
  ['  \tTime t ;', 'Time'],
  ['Unused Timestamp s ;', 'Timestamp'],
  ['TimestampTZ z ; <', 'TimestampTZ'],
  ['Categorical c ; <', 'Categorical'],
  ['<', undefined],
  ['Dateline d ; <', undefined],
  ['Unused', undefined],
];
for (const [prefix, expected] of declaredTypeCases) {
  assert.strictEqual(analyzeCompletionPrefix(prefix).declaredType, expected, prefix);
}

const hashWordCases = [
  ['#', '#'],
  ['Numerical x = EQ(Age, #Mis', '#Mis'],
  ['#Khiops', '#Khiops'],
  ['Numerical x = EQ(Age, ', undefined],
  ['Numerical x = EQ(Age, #Missing)', undefined],
  ['Categorical c = Concat("#Mis', undefined],
  ['Categorical `a#Mis', undefined],
  ['Numerical x ; // #Mis', undefined],
];
for (const [prefix, expected] of hashWordCases) {
  assert.strictEqual(analyzeCompletionPrefix(prefix).hashWord, expected, prefix);
}

// The replacement span includes typed quoting and scope dots, but excludes completed or numeric operands.
const partialCases = [
  ['Sum(', { length: 0, dots: 0, word: '' }],
  ['Sum(Ag', { length: 2, dots: 0, word: 'Ag' }],
  ['Sum(a, Ag', { length: 3, dots: 0, word: 'Ag' }],             // the blank before it is part of it
  ['Sum(.', { length: 1, dots: 1, word: '' }],
  ['Sum(..Ag', { length: 4, dots: 2, word: 'Ag' }],
  ['Sum(. Ag', { length: 4, dots: 1, word: 'Ag' }],
  ['Sum(`a b', { length: 4, dots: 0, word: '`a b' }],
  ['Sum(.`a b', { length: 5, dots: 1, word: '`a b' }],
  ['Sum(`a``b', { length: 5, dots: 0, word: '`a``b' }],           // a doubled backquote is inside the name
  ['Sum(`a b`, `c', { length: 3, dots: 0, word: '`c' }],         // an earlier name is closed
  ['Sum(#Mis', { length: 4, dots: 0, word: '#Mis' }],
  ['Sum(3.', { length: 0, dots: 0, word: '' }],                    // the dot belongs to the number
  ['Sum(12', { length: 0, dots: 0, word: '' }],
  ['Sum(a.', { length: 0, dots: 0, word: '' }],
  ['Sum(`a`.', { length: 0, dots: 0, word: '' }],
  ['Sum("a".', { length: 0, dots: 0, word: '' }],
];
for (const [prefix, expected] of partialCases) {
  assert.deepStrictEqual(partialOperand(prefix), expected, `partialOperand(${JSON.stringify(prefix)})`);
}

// A small rule catalogue keeps operand-position expectations explicit, including variadic and mapped outputs.
const paramTypes = new Map([
  ['EQ', ['Numerical', 'Numerical']],
  ['Diff', ['Numerical', 'Numerical']],
  ['Min', ['Numerical', '...']],
  ['Concat', ['Categorical', '...']],
  ['SwitchC', ['Numerical', 'Categorical', 'Categorical', '...']],
  ['TableMean', ['Table', 'Numerical']],
  ['CopyBlock', ['Block(Numerical)']],
  ['Ignore', ['any', 'Numerical']],
  ['Deploy', ['any', 'Numerical', '...']],
  ['BuildMappingTest', ['Numerical', '...']],
]);
/** Exercise the real cursor path, including the enclosing declaration required for a scope. */
function operandAt(text, rules) {
  const body = text.includes('=') ? text : 'Numerical x = ' + text;
  const source = 'Dictionary D {\n' + body;
  const partial = partialOperand(source);
  return operandSiteAt(scanDocument(source), rules, source.length - partial.length, partial.dots);
}

// These cases exercise the real scan-to-operand path, not only the line-local prefix helper.
const operandCases = [
  ['EQ(', 'Numerical'],
  ['Numerical x = EQ(Age, ', 'Numerical'],
  ['Numerical x = EQ(Age, #Mis', 'Numerical'],       // the operand being typed does not count
  ['Numerical x = EQ(Age,\n    ', 'Numerical'],       // continued on the next line
  ['Numerical x = EQ(Age, // note\n    ', 'Numerical'], // a comment does not change the position
  ['Numerical x = EQ(Concat("a", "b"), ', 'Numerical'], // a closed call is behind
  ['Numerical x = EQ(Min(', 'Numerical'],              // the innermost call decides
  ['Categorical c = Concat(Age, EQ(', 'Numerical'],
  ['Numerical x = Min(Age, Age, ', 'Numerical'],       // varargs repeat the parameter before `...`
  ['Categorical c = SwitchC(Age, "a", "b", ', 'Categorical'],
  ['Categorical c = SwitchC(', 'Numerical'],
  ['Numerical x = TableMean(t, ', 'Numerical'],
  ['Numerical x = TableMean(', 'Table'],
  ['BuildMappingTest(source : ', 'output'],
  ['BuildMappingTest(source : target, ', 'output'],
  ['Numerical x = Ignore(Age, ', 'Numerical'],
  ['Numerical x = Deploy(grid, ', 'Numerical'],
  ['Numerical x = Deploy(grid, 1, ', 'any'],              // `...` repeats nothing after an `any` parameter
  ['Numerical x = EQ(Age, 3, ', null],                  // a known fixed-arity rule has no third operand
  ['Numerical x = Diff(Age, 3, ', null],
  ['Numerical x = EQ(Age ', undefined],                 // not at the start of an operand
  ['Numerical x = EQ(Age, 3 ', undefined],
  ['Numerical x = EQ(Age, "a, ', undefined],            // in a string
  ['Numerical x = EQ(Age, `a, ', 'Numerical'],          // the start of a backquoted name, which may hold a comma
  ['Numerical x = EQ(Age, "a`, ', undefined],            // a backquote inside a string is nothing
  ['Numerical x = EQ(Age, .', 'Numerical'],             // the dots of the scope operator, then a name
  ['Numerical x = EQ(Age, ..Ag', 'Numerical'],
  ['Numerical x = EQ(Age, . Ag', 'Numerical'],
  ['Numerical x = EQ(Age, 3.', undefined],              // the dot of a number
  ['Numerical x = EQ(Age, 12', undefined],              // a number being typed
  ['Numerical x = EQ(Age, `a b`.', undefined],          // not behind a name
  ['Numerical x = EQ("a(", ', 'Numerical'],             // a quoted parenthesis opens nothing
  ['Numerical x = EQ(Age, Age)', undefined],
  ['Numerical x = EQ(Age, Age) ', undefined],
  ['Numerical x = EQ(Age); Numerical y = ', undefined], // a statement end closes the call
  ['Numerical x = ', undefined],
  ['Numerical x = EQ', undefined],
  ['Numerical x = Unknown(', undefined],
  ['Numerical x = CopyBlock(', 'Block(Numerical)'],     // not a plain Numerical, so no `#Missing`
  ['Table(Other) t ; Numerical x = EQ(', 'Numerical'],
  ['#Khiops 9.0 (beta\nNumerical x = EQ(', 'Numerical'],
];
for (const [text, expected] of operandCases) {
  const site = operandAt(text, { ...RULE_MAPS, paramTypes, outputTypes: new Map([['BuildMappingTest', ['any', '...']]]) });
  const actual = site?.kind === 'exhausted' ? null : site?.kind === 'output' ? 'output' : site?.expected;
  assert.strictEqual(actual, expected, text);
}

// Every registered rule is checked at its next argument boundary to catch stale arity metadata.
for (const rule of DERIVATION_RULES) {
  const types = RULE_MAPS.paramTypes.get(rule.label);
  const varargs = types.indexOf('...');
  const fixedArguments = varargs === -1 ? types.length : varargs;
  const argumentsWritten = Array(fixedArguments).fill('value').join(', ');
  const text = `Numerical x = ${rule.label}(${argumentsWritten}, `;
  const site = operandAt(text, RULE_MAPS);
  assert.strictEqual(site?.kind, varargs === -1 ? 'exhausted' : 'input', `${rule.label}: operand arity from ${rule.signature}`);
}
console.log(`Completion context tests passed (${cases.length + metadataKeyCases.length + declaredTypeCases.length + hashWordCases.length + operandCases.length + partialCases.length} cases).`);
