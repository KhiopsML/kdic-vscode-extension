#!/usr/bin/env node
// Tests completion items produced for KDIC documents.
'use strict';

const assert = require('assert');
const Module = require('module');
const { KdicTextDocument } = require('../out/kdic-text-document');

let completionProvider;
let hoverProvider;
let completionTriggers;
const disposable = {};
class Position {
  constructor(line, character) { this.line = line; this.character = character; }
}
class Range {
  constructor(start, end) { this.start = start; this.end = end; }
}
class CompletionItem {
  constructor(label, kind) { this.label = label; this.kind = kind; }
}
class StringValue {
  constructor(value = '') { this.value = value; }
  appendCodeblock(value, language) { this.value += `\`\`\`${language}\n${value}\n\`\`\`\n`; }
  appendMarkdown(value) { this.value += value; }
}
class Hover {
  constructor(contents, range) { this.contents = contents; this.range = range; }
}
// Register the real providers against a minimal VS Code API double so assertions exercise production decisions.
const vscode = {
  Position, Range, CompletionItem, Hover,
  MarkdownString: StringValue,
  SnippetString: StringValue,
  CompletionItemKind: { Keyword: 0, TypeParameter: 1, Function: 2, Class: 3, Property: 4, Constant: 5, Variable: 6 },
  languages: {
    registerCompletionItemProvider: (_selector, provider, ...triggers) => {
      completionProvider = provider; completionTriggers = triggers; return disposable;
    },
    registerHoverProvider: (_selector, provider) => { hoverProvider = provider; return disposable; },
    registerDocumentFormattingEditProvider: (_selector, _provider) => disposable,
  },
};
const originalLoad = Module._load;
try {
  Module._load = function (request, ...args) {
    return request === 'vscode' ? vscode : originalLoad.call(this, request, ...args);
  };
  require('../out/language-features').registerLanguageFeatures({ subscriptions: [] });
} finally {
  Module._load = originalLoad;
}

function completionItems(prefix, before = 'Dictionary Main\n{\n', after = '\n};') {
  const text = before + prefix + after;
  const lines = text.split('\n');
  const line = before.split('\n').length - 1;
  const position = new Position(line, prefix.length);
  const document = Object.assign(new KdicTextDocument(text), {
    lineAt: arg => ({ text: lines[typeof arg === 'number' ? arg : arg.line] }),
    offsetAt: pos => lines.slice(0, pos.line).reduce((total, text) => total + text.length + 1, 0) + pos.character,
    getText: range => range ? text.slice(0, before.length + prefix.length) : text,
  });
  return completionProvider.provideCompletionItems(document, position);
}

function completions(...args) {
  return completionItems(...args).map(item => item.label);
}

function hover(label) {
  const range = new Range(new Position(0, 0), new Position(0, label.length));
  return hoverProvider.provideHover({ getWordRangeAtPosition: () => range, getText: () => label }, new Position(0, 0));
}

const { DERIVATION_RULES } = require('../out/derivation-rules');
const instanceBuildingRules = DERIVATION_RULES.filter(rule => rule.detail === 'instance building');

/** Variables to complete: a dictionary around the line being typed, and one that an entity of it points to. */
const VARIABLES = {
  before: 'Dictionary Main\n{\n  Categorical id;\n  Numerical age;\n  Entity(Other) other;\n',
  after: '\n};\n\nDictionary Other\n{\n  Numerical amount;\n  Categorical `unit shop`;\n};',
};

function normal(prefix) {
  const labels = completions(prefix);
  assert.ok(labels.includes('Numerical'), `${prefix}: expected type suggestions`);
  assert.ok(labels.includes('Unused'), `${prefix}: expected Unused`);
  assert.ok(labels.includes('TableCount'), `${prefix}: expected rule suggestions`);
}

const tests = [
  // Lexical context cases ensure quotes and metadata do not masquerade as comments or derivation assignments.
  ...[
    'Categorical "a//b"',
    'Categorical `a//b`',
    'Categorical "a=b"',
    'Categorical `a=b`',
    'Categorical "a""//b=',
    'Categorical `a``//b=',
    'Categorical "a""//b="',
    'Categorical `a``//b=`',
    'Categorical "a//b=',
    'Categorical `a//b=',
    'Categorical "<Meta=x>"',
    'Categorical x <Meta="a > b // c = d">',
  ].map(prefix => [prefix, () => normal(prefix)]),
  ['real comment after quoted marker', () => assert.deepStrictEqual(completions('Categorical "a//b" // comment'), [])],
  ['real comment after quoted identifier', () => assert.deepStrictEqual(completions('Categorical `a//b` // comment'), [])],
  ['ordinary block', () => normal('Categorical value')],
  ['real assignment after metadata', () => {
    const labels = completions('Categorical x <Meta="a=b"> = ');
    assert.ok(labels.includes('TableCount'));
    assert.ok(!labels.includes('Numerical'));
    assert.ok(!labels.includes('Unused'));
  }],
  ['metadata keys', () => {
    const keys = ['DateFormat', 'TimeFormat', 'TimestampFormat', 'TimestampTZFormat'];
    for (const prefix of ['Categorical c ; <', 'Date d ; <Da', '<', 'Date d ; <A> <']) {
      assert.deepStrictEqual(completions(prefix), keys, prefix);
    }
    assert.strictEqual(completionItems('Date d ; <')[0].insertText.value, 'DateFormat="${1:DD/MM/YYYY}"');
  }],
  ['metadata key of the declared type first', () => {
    for (const [prefix, key] of [
      ['Date d ; <', 'DateFormat'], ['Time t ; <', 'TimeFormat'], ['Unused Timestamp s ; <', 'TimestampFormat'],
      ['TimestampTZ z ; <', 'TimestampTZFormat'],
    ]) {
      const items = completionItems(prefix);
      assert.deepStrictEqual(items.filter(item => item.preselect).map(item => item.label), [key], prefix);
      assert.strictEqual([...items].sort((a, b) => a.sortText.localeCompare(b.sortText))[0].label, key, prefix);
    }
    assert.ok(completionItems('<').every(item => !item.preselect));
  }],
  ['no metadata key in a comment, quoted text or outside a dictionary', () => {
    assert.deepStrictEqual(completions('Date d ; // <'), []);
    assert.ok(!completions('Categorical c = Concat("<').includes('DateFormat'));
    assert.deepStrictEqual(completions('Dictionary D <', ''), []);
  }],
  ['#Missing where a rule expects a Numerical', () => {
    for (const prefix of [
      'Numerical x = EQ(Age, ', 'Numerical x = EQ(', 'Numerical x = Sum(Age, Age, ', 'Numerical x = Sum(Age, Sum(',
      'Numerical x = Sum(Age, Mi', 'Numerical x = Sum(Age,\t', 'Numerical x = TableMean(t, ',
    ]) {
      assert.ok(completions(prefix).includes('#Missing'), prefix);
    }
    // The list stays the usual one, with `#Missing` added.
    assert.ok(completions('Numerical x = EQ(Age, ').includes('TableCount'));
    const [item] = completionItems('Numerical x = EQ(Age, ').filter(candidate => candidate.label === '#Missing');
    assert.strictEqual(item.range, undefined);
  }],
  ['fixed-arity rules stop suggesting operands while variadic rules continue', () => {
    assert.ok(completions('Numerical x = Diff(age, ').includes('Sum'));
    assert.deepStrictEqual(completions('Numerical x = Diff(age, amount, '), []);
    assert.ok(completions('Numerical x = Sum(age, amount, ').includes('Sum'));
  }],
  ['#Missing on a continuation line', () => {
    assert.ok(completions('    ', 'Dictionary Main\n{\n  Numerical x = Sum(Age,\n').includes('#Missing'));
    assert.ok(completions('    ', 'Dictionary Main\n{\n  Numerical x = Sum(Age, // note\n').includes('#Missing'));
  }],
  ['missing-value documentation in completion and hover', () => {
    const items = new Map(completionItems('Numerical x = ').map(item => [item.label, item]));
    const missing = completionItems('Numerical x = EQ(Age, ').find(item => item.label === '#Missing').documentation.value;
    for (const text of ['equals itself', 'EQ(value, #Missing)', 'RecodeMissing']) {
      assert.ok(missing.includes(text), text);
    }
    for (const [label, text] of [
      ['EQ', '#Missing equals itself'], ['Lc', 'empty value equals itself'],
      ['Not', 'including #Missing'], ['IfC', '#Missing is true'],
      ['Sum', 'operand is missing'], ['Mean', 'all values are missing'],
    ]) {
      assert.ok(items.get(label).documentation.value.includes(text), `${label}: completion`);
      assert.ok(hover(label).contents.value.includes(text), `${label}: hover`);
    }
  }],
  ['table and fallback documentation in completion and hover', () => {
    const items = new Map(completionItems('Numerical x = ').map(item => [item.label, item]));
    for (const [label, text] of [
      ['SwitchC', 'index is missing or out of bounds'], ['Hash', 'max is missing or less than 1'],
      ['TableAt', 'entity does not exist'], ['TableSum', 'all values are missing'],
      ['TableCount', '0 for an empty table'], ['TableSelection', 'including #Missing'],
      ['TextListAt', 'index is missing or out of bounds'], ['TargetRankDensityAt', 'missing rank is treated as 0'],
    ]) {
      assert.ok(items.get(label).documentation.value.includes(text), `${label}: completion`);
      assert.ok(hover(label).contents.value.includes(text), `${label}: hover`);
    }
  }],
  ['date and time operand documentation in completion and hover', () => {
    const items = new Map(completionItems('Numerical x = ').map(item => [item.label, item]));
    for (const [label, text] of [
      ['AddDays', 'dayNumber must be an integer'], ['BuildDate', 'integer year'],
      ['BuildTime', 'integer hour'], ['AddSeconds', 'possibly fractional'],
      ['AddSecondsTSTZ', 'not finite'], ['BuildTimestampTZ', 'must be an integer'],
    ]) {
      assert.ok(items.get(label).documentation.value.includes(text), `${label}: completion`);
      assert.ok(hover(label).contents.value.includes(text), `${label}: hover`);
    }
  }],
  ['no #Missing elsewhere', () => {
    for (const prefix of [
      'Numerical x = ', 'Numerical x = EQ(Age ', 'Numerical x = EQ(Age, 3, ', 'Categorical c = Concat("a", ',
      'Categorical c = Concat(Age, ', 'Numerical x = Sum(Age, Concat(', 'Numerical x = Unknown(',
      'Numerical x = EQ(Age, "a, ', 'Numerical x = EQ(Age); Numerical y = ', 'Numerical x = TableMean(',
      'Numerical x = CopyBlock(', 'Categorical c',
    ]) {
      assert.ok(!completions(prefix).includes('#Missing'), prefix);
    }
    assert.ok(!completions('Numerical x = EQ(Age, ', 'Dictionary Main\n').includes('#Missing')); // outside a block
  }],
  ['typing # offers only #Missing, which replaces what was typed', () => {
    for (const typed of ['#', '#M', '#Mis']) {
      const prefix = `Numerical x = EQ(Age, ${typed}`;
      const items = completionItems(prefix);
      assert.deepStrictEqual(items.map(item => item.label), ['#Missing'], prefix);
      assert.strictEqual(items[0].range.start.character, prefix.length - typed.length, prefix);
      assert.strictEqual(items[0].range.end.character, prefix.length, prefix);
    }
  }],
  ['typing # where #Missing is not possible offers nothing', () => {
    assert.deepStrictEqual(completions('Categorical c = Concat("a", #'), []);
    assert.deepStrictEqual(completions('Numerical x = #'), []);
    assert.deepStrictEqual(completions('#Khiops', ''), []); // the header line of a file
    assert.deepStrictEqual(completions('#', ''), []);
  }],
  ['variables of the dictionary', () => {
    const items = completionItems('Numerical x = Sum(', VARIABLES.before, VARIABLES.after);
    const variables = items.filter(item => item.kind === 6);
    assert.deepStrictEqual(variables.map(item => item.label), ['age']); // not x, whose derivation this is
    assert.ok(items.some(item => item.label === 'TableCount'), 'the rules are still offered');
    assert.ok(!items.some(item => item.label === 'Numerical'), 'no type in a derivation');
    const byName = Object.fromEntries(variables.map(item => [item.label, item]));
    assert.strictEqual(byName.age.detail, 'Numerical');
    assert.ok(variables.every(item => item.documentation.value === 'Variable of this dictionary.'));
  }],
  ['instance-building outputs offer only target variables', () => {
    assert.ok(completionTriggers.includes(':'));
    const before = 'Dictionary Main {\n Numerical source;\n';
    const target = '\nDictionary Result { Numerical number; Categorical label; { Numerical m; <VarKey=1> } B; };';
    for (const prefix of ['Entity(Result) x = BuildEntity(source, source : ', 'Entity(Result) x = BuildEntity(source, source : number, ']) {
      const items = completionItems(prefix, before, '); };' + target);
      assert.strictEqual(items.length, 3, `expected only target variables, got ${items.length}`);
      assert.deepStrictEqual(items.map(item => item.label), ['number', 'label', 'm']);
      assert.ok(items.every(item => item.kind === 6));
      assert.strictEqual(completions(prefix, before, '); };' + target + target).length, 0);
    }
    const prefix = 'Entity(Graph) x = BuildGraph(nodes, id, edges, first, last : Nodes, ';
    assert.deepStrictEqual(completions(prefix, before,
      '); };\nDictionary Graph { Table(Node) Nodes; };\nDictionary Node { Entity(Data) row; Categorical id; };'),
      ['row', 'id']);
  }],
  ['expected type, variadic any and exhausted input are independent of scope', () => {
    const unresolved = completions('Numerical x = TableMean(unknown, ', VARIABLES.before, VARIABLES.after);
    assert.ok(unresolved.includes('Sum') && unresolved.includes('#Missing'));
    assert.ok(!unresolved.includes('age') && !unresolved.includes('amount') && !unresolved.includes('Concat'));
    const any = completions('Entity(Other) x = BuildEntity(age, ', VARIABLES.before, VARIABLES.after);
    assert.ok(any.includes('age') && any.includes('id') && any.includes('Concat') && any.includes('Sum'));
    assert.deepStrictEqual(completions('Numerical x = EQ(age, 1, ', VARIABLES.before, VARIABLES.after), []);
    assert.deepStrictEqual(completions('Numerical x = Sum(age, // ', VARIABLES.before, VARIABLES.after), []);
  }],
  ['relation operands use their declared type', () => {
    const before = `${VARIABLES.before}  Table(Other) rows;\n`;
    const table = completionItems('Numerical x = TableCount(', before, VARIABLES.after).filter(item => item.kind === 6);
    assert.deepStrictEqual(table.map(item => item.label), ['rows']);
    assert.strictEqual(table[0].detail, 'Table(Other)');
    const entity = completionItems('Numerical x = GetValue(', before, VARIABLES.after).filter(item => item.kind === 6);
    assert.deepStrictEqual(entity.map(item => item.label), ['other']);
    assert.strictEqual(entity[0].detail, 'Entity(Other)');
  }],
  ['nested rules match the expected type, retaining unknown and union results', () => {
    const numerical = completions('Numerical x = Sum(', VARIABLES.before, VARIABLES.after);
    assert.ok(numerical.includes('Sum') && numerical.includes('If') && numerical.includes('Copy'));
    assert.ok(!numerical.includes('Concat') && !numerical.includes('BuildEntity'));
    const categorical = completions('Categorical x = Concat(', VARIABLES.before, VARIABLES.after);
    assert.ok(categorical.includes('Concat') && categorical.includes('If') && categorical.includes('Copy'));
    assert.ok(!categorical.includes('Sum'));
    const any = completions('Numerical x = Copy(', VARIABLES.before, VARIABLES.after);
    assert.ok(any.includes('Sum') && any.includes('Concat') && any.includes('age') && any.includes('id'));
    assert.ok(!any.includes('BuildEntity'), 'rules forbidden as operands are not proposed');
    const table = completions('Numerical x = TableCount(', VARIABLES.before, VARIABLES.after);
    assert.ok(table.includes('TableSelection') && !table.includes('Sum') && !table.includes('BuildTableView'));
    assert.ok(table.includes('BuildTemporalJoin'), 'unverified rules remain available');
  }],
  ['variables on a continuation line and after a name started', () => {
    for (const [prefix, before] of [
      ['ag', `${VARIABLES.before}Numerical x = Sum(id,\n`],
      ['Numerical x = Sum(ag', VARIABLES.before],
    ]) {
      const labels = completions(prefix, before, VARIABLES.after);
      assert.ok(labels.includes('age') && !labels.includes('id'), prefix);
    }
  }],
  ['an open nested call sees later declarations past a comment and an unfinished quote', () => {
    const before = 'Dictionary Main\n{\n Categorical x = Concat("a""//b", // )\n';
    const after = 'b`));\n Unused Categorical `a``b`;\n Numerical number;\n};';
    const items = completionItems('    Concat(`a``', before, after).filter(item => item.kind === 6);
    assert.deepStrictEqual(items.map(item => item.label), ['a`b']);
    assert.strictEqual(items[0].insertText, '`a``b`');
  }],
  ['variables of the table of the first operand', () => {
    const items = completionItems('Numerical x = TableMean(other, ', VARIABLES.before, VARIABLES.after);
    const variables = items.filter(item => item.kind === 6);
    assert.deepStrictEqual(variables.map(item => item.label), ['amount']);
    assert.ok(variables.every(item => item.documentation.value === "Variable of dictionary 'Other'."));
  }],
  ['variables behind a dot are those of the scope above', () => {
    const items = completionItems('Numerical x = TableMean(other, GE(amount, .', VARIABLES.before, VARIABLES.after);
    const labels = items.map(item => item.label);
    assert.deepStrictEqual(items.filter(item => item.kind === 6).map(item => item.label), ['age']);
    assert.ok(labels.includes('Sum') && !labels.includes('Concat'), 'a compatible call can follow a dot');
    assert.ok(!labels.includes('Numerical') && !labels.includes('#Missing'), 'neither a type nor #Missing follows a dot');
  }],
  ['a name that needs backquotes is inserted with them', () => {
    const [item] = completionItems('Categorical x = GetValueC(other, ', VARIABLES.before, VARIABLES.after).filter(candidate => candidate.label === 'unit shop');
    assert.strictEqual(item.insertText, '`unit shop`');
    assert.strictEqual(item.filterText, '`unit shop`');
    const [plain] = completionItems('Numerical x = TableMean(other, ', VARIABLES.before, VARIABLES.after).filter(candidate => candidate.label === 'amount');
    assert.strictEqual(plain.insertText, undefined);
  }],
  ['an opening backquote already typed is replaced, with the closing one', () => {
    const prefix = 'Categorical x = GetValueC(other, `un';
    const [item] = completionItems(prefix, VARIABLES.before, '`)\n};\n\nDictionary Other\n{\n  Numerical amount;\n  Categorical `unit shop`;\n};')
      .filter(candidate => candidate.label === 'unit shop');
    assert.strictEqual(item.range.start.character, prefix.length - 3);
    assert.strictEqual(item.range.end.character, prefix.length + 1);
    const [open] = completionItems(prefix, VARIABLES.before, VARIABLES.after).filter(candidate => candidate.label === 'unit shop');
    assert.strictEqual(open.range.end.character, prefix.length, 'nothing to replace after the cursor when no backquote was added');
  }],
  ['no variable where the scope is not known', () => {
    for (const prefix of ['Numerical x = Mystery(', 'Numerical x = Sum(age ', 'Numerical x = ', 'Numerical x = Sum(.', 'Numerical x = TableMean(age, ']) {
      const labels = completions(prefix, VARIABLES.before, VARIABLES.after);
      assert.ok(!labels.includes('age') && !labels.includes('amount'), prefix);
    }
  }],
  ['a dot elsewhere than before a name offers nothing', () => {
    for (const prefix of ['Numerical x = Sum(age, 3.', 'Numerical x = Sum(age.', 'Categorical c = Concat("a.', 'Numerical x = Sum(`a b`.']) {
      assert.deepStrictEqual(completions(prefix, VARIABLES.before, VARIABLES.after), [], prefix);
    }
  }],
  ['a document too large is completed from the line only', () => {
    const big = `${VARIABLES.before}${'  Numerical filler;\n'.repeat(60000)}`;
    const labels = completions('Numerical x = Sum(', big, VARIABLES.after);
    assert.ok(labels.includes('TableCount'), 'the rules are still offered');
    assert.ok(!labels.includes('filler') && !labels.includes('age'), 'no variable is read from a document that large');
    assert.ok(!labels.includes('#Missing'));
    assert.deepStrictEqual(completions('Numerical x = Sum(age.', big, VARIABLES.after), []);
    assert.deepStrictEqual(completions('Table(', big, VARIABLES.after), [], 'the dictionary names are not read either');
    // A document just under the size still gets them.
    const small = `${VARIABLES.before}${'  Numerical filler;\n'.repeat(1000)}`;
    assert.ok(completions('Numerical x = Sum(', small, VARIABLES.after).includes('age'));
  }],
  // Blocks share the operand namespace, but only when their member type is compatible.
  ['variable blocks match the expected block type', () => {
    const before = `${VARIABLES.before}  {\n    Numerical a; <VarKey="a">\n  } zones;\n  {\n    Categorical c; <VarKey="a">\n  } categories;\n  {\n    Numerical b; <VarKey="a">\n`;
    const items = completionItems('  } Copy = CopyBlock(', before, VARIABLES.after);
    const byName = Object.fromEntries(items.filter(item => item.kind === 6).map(item => [item.label, item]));
    assert.strictEqual(byName.zones.detail, 'Block');
    assert.strictEqual(byName.zones.documentation.value, 'Variable block of this dictionary.');
    assert.ok(!byName.age && !byName.categories, 'neither plain variables nor incompatible blocks are offered');
    assert.ok(!byName.Copy, 'not the block whose derivation this is');
    assert.ok(!completions('Numerical x = Sum(', before, VARIABLES.after).includes('zones'));
    const categorical = completions('  } Copy = CopyBlockC(', before, VARIABLES.after);
    assert.ok(categorical.includes('categories') && !categorical.includes('zones'));
    assert.ok(categorical.includes('CopyBlockC') && !categorical.includes('Sum'));
    const any = completions('Numerical x = Copy(', before, VARIABLES.after);
    assert.ok(any.includes('categories') && any.includes('zones') && any.includes('age'));
  }],
  ['top level', () => assert.deepStrictEqual(completions('', ''), ['Dictionary', 'Root', 'Unused'])],
  ['dictionary key fields are native categorical variables of that dictionary', () => {
    const after = `)
{
  Categorical id;
  Unused Categorical code;
  Numerical number;
  Categorical calculated = Concat(id, code);
  Categorical \`name with spaces\`;
  {
    Categorical sparse; <VarKey="sparse">
  } block = CopyBlock(other);
};
Dictionary Other { Categorical other; };`;
    for (const prefix of ['Root Dictionary Main (', 'Root Dictionary Main (co']) {
      assert.deepStrictEqual(completions(prefix, '', after), ['id', 'code', 'name with spaces'], prefix);
    }
    const [item] = completionItems('Dictionary Main (', '', after).filter(candidate => candidate.label === 'name with spaces');
    assert.strictEqual(item.insertText, '`name with spaces`');
    assert.strictEqual(item.detail, 'Categorical');
  }],
  ['dictionary key completion works with an unfinished header and after a comma', () => {
    assert.ok(completionTriggers.includes(','));
    const after = '\n{\n Categorical id;\n Categorical code;\n};';
    assert.deepStrictEqual(completions('Dictionary Main (id,', '', after), ['code']);
    assert.deepStrictEqual(completions('Dictionary Main (', '', after), ['id', 'code']);
    assert.deepStrictEqual(completions('  co', 'Root Dictionary Main (id, // first key\n', after), ['code']);
  }],
  ['dictionary keys exclude other listed fields and replace quoted prefixes', () => {
    const after = '`, code) { Categorical id; Categorical code; Categorical `name with spaces`; };';
    const prefix = 'Dictionary Main (id, `nam';
    const items = completionItems(prefix, '', after);
    assert.deepStrictEqual(items.map(item => item.label), ['name with spaces']);
    assert.strictEqual(items[0].range.start.character, prefix.length - 4);
    assert.strictEqual(items[0].range.end.character, prefix.length + 1);
    assert.deepStrictEqual(completions('Dictionary Main (id, ', '', 'code) { Categorical id; Categorical code; };'), []);
    assert.deepStrictEqual(completions('Dictionary Main (id', '', ', code) { Categorical id; Categorical code; };'), ['id']);
  }],
  ['multiline key lists, comments and quoted delimiters', () => {
    const before = 'Dictionary Main (\n  `id (part)`, // previous key\n';
    const after = '\n) { Categorical `id (part)`; Categorical code; };';
    assert.deepStrictEqual(completions('  ', before, after), ['code']);
    assert.deepStrictEqual(completions('  // comment', before, after), []);
    assert.deepStrictEqual(completions('  # comment', before, after), []);
    assert.deepStrictEqual(completions('Dictionary Main (id ', '', ') { Categorical id; };'), ['Dictionary', 'Root', 'Unused']);
  }],
  ['relation target', () => {
    assert.deepStrictEqual(completions('Table( ', '// Dictionary Hidden\nDictionary Other {};\nDictionary Main\n{\n'), ['Other', 'Main']);
    const before = '// Dictionary Hidden\nDictionary First (id,\n{\n Categorical id;\n'
      + ' Categorical `Dictionary Fake`; <Label="Dictionary Missing">\n Categorical s = CopyC("Dictionary String");\n';
    for (const prefix of ['Table(', 'Entity( ']) {
      const items = completionItems(prefix, before,
        'First) t;\n};\nDictionary `A`` B` {};\nDictionary First {};\nDictionary `Order Lines` {};');
      assert.deepStrictEqual(items.map(item => [item.label, item.insertText]),
        [['First', 'First'], ['A` B', '`A`` B`'], ['Order Lines', '`Order Lines`']]);
    }
  }],
  ['line-only completion never requests the document text above the cutoff', () => {
    const line = 'Numerical result = Sum(';
    const document = {
      lineCount: 2, lineAt: () => ({ text: line }), offsetAt: () => 1000001,
      getText: () => assert.fail('unexpected whole-document analysis'),
    };
    const items = completionProvider.provideCompletionItems(document, new Position(1, line.length));
    assert.ok(items.some(item => item.label === 'Sum'));
    assert.ok(!items.some(item => item.label === '#Missing' || item.kind === 6));
  }],
  ['instance-building rules have completion and hover documentation', () => {
    const items = new Map(completionItems('Categorical x = ').map(item => [item.label, item]));
    assert.strictEqual(instanceBuildingRules.length, 12);
    for (const rule of instanceBuildingRules) {
      const item = items.get(rule.label);
      assert.ok(item, `${rule.label}: completion item`);
      assert.ok(item.documentation.value.includes(rule.signature), `${rule.label}: completion signature`);
      assert.ok(item.documentation.value.includes(rule.documentation), `${rule.label}: completion documentation`);
      const result = hover(rule.label);
      assert.ok(result.contents.value.includes(rule.signature), `${rule.label}: hover signature`);
      assert.ok(result.contents.value.includes(rule.documentation), `${rule.label}: hover documentation`);
    }
  }],
];

let failures = 0;
for (const [name, test] of tests) {
  try { test(); } catch (error) {
    failures++;
    console.error(`FAIL ${name}: ${error.message}`);
  }
}
assert.strictEqual(failures, 0, `${failures} completion test(s) failed`);
console.log(`Completion tests passed (${tests.length} cases).`);
