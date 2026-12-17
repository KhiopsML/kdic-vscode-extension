#!/usr/bin/env node
// Regression tests for KDIC formatting and token preservation.
'use strict';

const assert = require('assert');
const { formatKdic } = require('../out/kdic-formatter');
const { tokenizeKdic } = require('../out/kdic-lexer');
const { validate } = require('../out/validator');
const { RULE_MAPS } = require('../out/rule-maps');
const { KdicTextDocument } = require('../out/kdic-text-document');

const options = { tabSize: 4, insertSpaces: true };

// Every formatting expectation also protects lexical content and must be stable on a second pass.
function assertTokensUnchanged(before, after) {
  const tokens = text => tokenizeKdic(text).map(({ kind, text: value }) => [kind, value]);
  assert.deepStrictEqual(tokens(after), tokens(before));
}

function assertFormatted(name, before, expected, settings = options) {
  const actual = formatKdic(before, settings);
  assert.strictEqual(actual, expected, name);
  assertTokensUnchanged(before, actual);
  assert.strictEqual(formatKdic(actual, settings), actual, `${name}: formatting is idempotent`);
}

assertFormatted(
  'dictionary and variable-block indentation with normalized spacing',
  'Root   Dictionary  Customer (id_customer ,id_country)\n{\nCategorical  id_customer  ;\n'
  + 'Numerical total=Product (quantity,price);<Label="x">// total\n{\n'
  + 'Unused Numerical item_count;<VarKey=1>\nNumerical item_total;<VarKey=2>\n} Items;\n};',
  'Root Dictionary Customer(id_customer, id_country)\n{\n           Categorical id_customer;\n'
  + '           Numerical total = Product(quantity, price); <Label="x"> // total\n           {\n'
  + '               Unused Numerical item_count; <VarKey=1>\n'
  + '                      Numerical item_total; <VarKey=2>\n           } Items;\n};',
);

assertFormatted(
  'align block braces with the surrounding type column at a two-space indent',
  'Dictionary Customer\n{\n\tTable(Usage) Usages;\n\t{\n'
  + '\t\t// Short calls\n\t\tNumerical `Count(Usages) where Duration <= 550`; <Cost=6.38188> <VarKey=1>\n'
  + '\t} `Count(Usages) per Duration(2)` = TablePartitionCount(`TablePartition(Usages) per Duration(2)`);\n};',
  'Dictionary Customer\n{\n         Table(Usage) Usages;\n         {\n'
  + '\n                  // Short calls\n'
  + '                  Numerical `Count(Usages) where Duration <= 550`; <Cost=6.38188> <VarKey=1>\n'
  + '         } `Count(Usages) per Duration(2)` = TablePartitionCount(`TablePartition(Usages) per Duration(2)`);\n};',
  { ...options, tabSize: 2 },
);

assertFormatted(
  'comments and quoted delimiters',
  '// Dictionary label\nDictionary D\n{\n// Variable note\nCategorical `name { // value`;\n'
  + 'Categorical text=Concat("a { // , = }","b"); // label\n};',
  '// Dictionary label\nDictionary D\n{\n\n           // Variable note\n           Categorical `name { // value`;\n'
  + '           Categorical text = Concat("a { // , = }", "b"); // label\n};',
);

assertFormatted(
  'multiline derivation indentation',
  'Dictionary D {\nNumerical x = Product(\na,\n    Sum(b,\n        c)\n);\n};',
  'Dictionary D {\n           Numerical x = Product(\n    a,\n    Sum(b,\n        c)\n    );\n};',
);

assertFormatted(
  'CRLF line endings',
  'Dictionary D\r\n{\r\nNumerical x=1;\r\n};\r\n',
  'Dictionary D\r\n{\r\n           Numerical x = 1;\r\n};\r\n',
);

assertFormatted(
  'align full-line comments with types, not Unused, in dictionaries and blocks',
  'Dictionary D\n{\nUnused Numerical a;\nCategorical b; // label\n// first\n// second\n'
  + 'Unused Categorical c;\n\n// already separated\n{\n// block member\nUnused Numerical d; <VarKey=1>\n'
  + '// block end\n} B;\n// dictionary end\n};',
  'Dictionary D\n{\n    Unused Numerical a;\n           Categorical b; // label\n\n           // first\n'
  + '           // second\n    Unused Categorical c;\n\n           // already separated\n           {\n\n'
  + '                      // block member\n               Unused Numerical d; <VarKey=1>\n\n'
  + '                      // block end\n           } B;\n\n           // dictionary end\n};',
);

assertFormatted(
  'preserve CRLF when separating comments',
  'Dictionary D\r\n{\r\n// note\r\nNumerical x;\r\n};\r\n',
  'Dictionary D\r\n{\r\n\r\n           // note\r\n           Numerical x;\r\n};\r\n',
);

assertFormatted(
  'align existing continuation operands',
  'Dictionary D {\n    Numerical x = Sum(a,\n        b);\n};',
  'Dictionary D {\n           Numerical x = Sum(a,\n                             b);\n};',
);

assertFormatted(
  'wrap an overlong derivation at its operand instead of after equals',
  'Dictionary D {\nNumerical veryLongVariableName = Sum(firstOperand, secondOperand);\n};',
  'Dictionary D {\n           Numerical veryLongVariableName = Sum(firstOperand,\n'
  + '                                                secondOperand);\n};',
  { ...options, maxLineLength: 50 },
);

assertFormatted(
  'preserve CRLF and the trailing label when wrapping an operand',
  'Dictionary D {\r\nNumerical longVariableName = Sum(a, b); // label\r\n};\r\n',
  'Dictionary D {\r\n           Numerical longVariableName = Sum(a,\r\n'
  + '                                            b); // label\r\n};\r\n',
  { ...options, maxLineLength: 45 },
);

assertFormatted(
  'do not wrap a derivation only because its label is long',
  'Dictionary D {\nNumerical x = Sum(a, b); // a label longer than the configured width\n};',
  'Dictionary D {\n           Numerical x = Sum(a, b); // a label longer than the configured width\n};',
  { ...options, maxLineLength: 40 },
);

assertFormatted(
  'preserve an existing line break after equals',
  'Dictionary D {\nNumerical x =\n    Sum(a, b);\n};',
  'Dictionary D {\n           Numerical x =\n        Sum(a, b);\n};',
  { ...options, maxLineLength: 50 },
);

const narrow = { ...options, maxLineLength: 50 };
// The outer call can move a nested call; its children must align to the final, not original, column.
for (const [body, expected] of [
  ['Numerical x = Sum(12345678, Product(1,\n2));',
    `Numerical x = Sum(12345678,\n${' '.repeat(29)}Product(1,\n${' '.repeat(37)}2));`],
  ['Numerical a; Numerical x = Sum(a, 1234567890, 2345678901);',
    `Numerical a; Numerical x = Sum(a,\n${' '.repeat(42)}1234567890,\n${' '.repeat(42)}2345678901);`],
]) {
  const before = `Dictionary D {\n${body} // keep\n};`;
  const after = `Dictionary D {\n           ${expected} // keep\n};`;
  assertFormatted('final operand columns on first pass', before, after, { ...options, maxLineLength: 45 });
  for (const source of [before, after]) {
    assert.deepStrictEqual(validate(new KdicTextDocument(source), RULE_MAPS).filter(d => d.severity === 0), []);
  }
}
assertFormatted(
  'wrap long derivations at outer operand boundaries',
  'Dictionary D {\nNumerical value = Sum(firstOperand, Product(secondOperand, thirdOperand), fourthOperand);\n};',
  'Dictionary D {\n           Numerical value = Sum(firstOperand,\n'
  + '                                 Product(secondOperand, thirdOperand),\n'
  + '                                 fourthOperand);\n};',
  narrow,
);

assertFormatted(
  'preserve existing breaks and quoted commas while wrapping',
  'Dictionary D {\nCategorical x = Concat("quoted, operand",\n'
  + '    otherOperand, lastOperand, "a long, single operand"); // label\n};',
  'Dictionary D {\n           Categorical x = Concat("quoted, operand",\n'
  + '                                  otherOperand,\n                                  lastOperand,\n'
  + '                                  "a long, single operand"); // label\n};',
  narrow,
);

assertFormatted(
  'align existing continuation operands with newly wrapped operands',
  'Dictionary D {\nNumerical x = Sum(firstOperand,\nsecondOperand, thirdOperand, fourthOperand);\n};',
  'Dictionary D {\n           Numerical x = Sum(firstOperand,\n'
  + '                             secondOperand,\n                             thirdOperand,\n'
  + '                             fourthOperand);\n};',
  { ...options, maxLineLength: 40 },
);

assertFormatted(
  'measure existing continuations after aligning them',
  'Dictionary D {\nNumerical x = Sum(firstOperand,\nsecondOperand, thirdOperand, fourthOperand);\n};',
  'Dictionary D {\n         Numerical x = Sum(firstOperand,\n'
  + '                           secondOperand,\n                           thirdOperand,\n'
  + '                           fourthOperand);\n};',
  { ...options, tabSize: 2, maxLineLength: 30 },
);

assertFormatted(
  'leave Structure derivations unwrapped',
  'Dictionary D {\nStructure(Model) model = Build(firstOperand, secondOperand, thirdOperand);\n};',
  'Dictionary D {\n           Structure(Model) model = Build(firstOperand, secondOperand, thirdOperand);\n};',
  narrow,
);

assertFormatted(
  'leave a short Structure derivation unwrapped when its declaration is long',
  'Dictionary D {\nStructure(Model) veryLongVariableName = Build(a, b);\n};',
  'Dictionary D {\n           Structure(Model) veryLongVariableName = Build(a, b);\n};',
  narrow,
);

const technicalOperands = Array.from({ length: 1000 }, (_, index) => `value${index}`).join(', ');
assertFormatted(
  'leave a generated Structure derivation with thousands of characters unwrapped',
  `Dictionary D {\nStructure(Model) model = Build(${technicalOperands});\n};`,
  `Dictionary D {\n           Structure(Model) model = Build(${technicalOperands});\n};`,
  narrow,
);

assertFormatted(
  'leave an indivisible long operand intact',
  'Dictionary D {\nCategorical x = Concat("this operand is much longer than the line width", lastOperand);\n};',
  'Dictionary D {\n           Categorical x = Concat("this operand is much longer than the line width",\n'
  + '                                  lastOperand);\n};',
  narrow,
);

assertFormatted(
  'use CRLF for inserted derivation breaks',
  'Dictionary D {\r\nNumerical x = Sum(firstOperand, secondOperand, thirdOperand);\r\n};\r\n',
  'Dictionary D {\r\n           Numerical x = Sum(firstOperand,\r\n'
  + '                             secondOperand,\r\n                             thirdOperand);\r\n};\r\n',
  narrow,
);

const prefix = '           Numerical x = Sum(';
const exactOperand = 'a'.repeat(120 - prefix.length - ', b);'.length);
assertFormatted(
  'leave a line exactly at the default limit intact',
  `Dictionary D {\n${prefix}${exactOperand}, b);\n};`,
  `Dictionary D {\n${prefix}${exactOperand}, b);\n};`,
);
assertFormatted(
  'wrap at an operand for a line one column beyond the default limit',
  `Dictionary D {\n${prefix}${exactOperand}a, b);\n};`,
  `Dictionary D {\n${prefix}${exactOperand}a,\n${' '.repeat(prefix.length)}b);\n};`,
);

const slightlyLongDerivation = 'Sum(alpha, b);';
const longName = 'v'.repeat(125 - '           Numerical '.length - ' = '.length - slightlyLongDerivation.length);
const longPrefix = `           Numerical ${longName} = Sum(`;
assertFormatted(
  'wrap at an operand when the original line is five columns too long',
  `Dictionary D {\nNumerical ${longName} = ${slightlyLongDerivation}\n};`,
  `Dictionary D {\n${longPrefix}alpha,\n${' '.repeat(longPrefix.length)}b);\n};`,
);

assertFormatted(
  'do not split instance-building output names',
  'Dictionary D {\nEntity(Target) x = BuildEntity(firstOperand, secondOperand : outputOne, outputTwo);\n};',
  'Dictionary D {\n           Entity(Target) x = BuildEntity(firstOperand,\n'
  + '                                          secondOperand : outputOne, outputTwo);\n};',
  narrow,
);

// Ambiguous or unsafe structure is left untouched instead of guessing at indentation or statement ownership.
assert.strictEqual(formatKdic('Dictionary D\n{\nNumerical x;\n', options), undefined, 'unclosed brace');
assert.strictEqual(formatKdic('}\n', options), undefined, 'unmatched closing brace');
assert.strictEqual(formatKdic('Dictionary D { { { } } };', options), undefined, 'ambiguous block nesting');
assertFormatted('unknown call in a block derivation',
  'Dictionary D {\n{\nNumerical a; <VarKey=1>\n} B = Mystery(first, second);\n};',
  `Dictionary D {\n           {\n                      Numerical a; <VarKey=1>\n           } B = Mystery(first,\n${' '.repeat(25)}second);\n};`,
  { ...options, maxLineLength: 25 });
assert.strictEqual(formatKdic('Dictionary D\r{\r};', options), undefined, 'isolated carriage return');

const incomplete = 'Dictionary D\n{\nNumerical x = Product(\na,\nb\n};';
const formattedIncomplete = formatKdic(incomplete, options);
assert.notStrictEqual(formattedIncomplete, undefined, 'incomplete derivation with balanced braces is formatted');
assertTokensUnchanged(incomplete, formattedIncomplete);

const tabs = formatKdic('Dictionary D\n{\n\tUnused Categorical x;\n\tNumerical y;\n};', {
  tabSize: 2, insertSpaces: false,
});
assert.strictEqual(tabs, 'Dictionary D\n{\n  Unused Categorical x;\n         Numerical y;\n};',
  'tabs are replaced with spaces and tabSize determines indentation');

console.log('KDIC formatter tests passed');
