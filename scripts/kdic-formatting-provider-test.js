#!/usr/bin/env node
// Tests the VS Code document-formatting provider for KDIC files.
'use strict';

const assert = require('assert');
const Module = require('module');

let formattingProvider;
let diskText = '';
let maxLineLength;
const disposable = {};

class Position {
  constructor(line, character) { this.line = line; this.character = character; }
}

class Range {
  constructor(start, end) { this.start = start; this.end = end; }
}

class StringValue {
  constructor(value = '') { this.value = value; }
  appendCodeblock(value, language) { this.value += `\`\`\`${language}\n${value}\n\`\`\`\n`; }
  appendMarkdown(value) { this.value += value; }
}

// Capture the registered formatter and provide only the VS Code APIs it needs, including document-scoped settings.
const vscode = {
  Position,
  Range,
  MarkdownString: StringValue,
  SnippetString: StringValue,
  CompletionItem: class { },
  CompletionItemKind: { Keyword: 0, TypeParameter: 1, Function: 2, Class: 3, Property: 4, Constant: 5, Variable: 6 },
  TextEdit: { replace: (range, newText) => ({ range, newText }) },
  workspace: {
    fs: { readFile: async () => Buffer.from(diskText) },
    getConfiguration(section, uri) {
      assert.strictEqual(section, 'kdic');
      assert.ok(uri, 'configuration is scoped to the document');
      return {
        get(key, defaultValue) {
          assert.strictEqual(key, 'formatting.maxLineLength');
          return maxLineLength === undefined ? defaultValue : maxLineLength;
        },
      };
    },
  },
  languages: {
    registerCompletionItemProvider: () => disposable,
    registerHoverProvider: () => disposable,
    registerDocumentFormattingEditProvider: (_selector, provider) => {
      formattingProvider = provider;
      return disposable;
    },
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

// `source` represents the bytes on disk, which may differ from VS Code's decoded editor text.
function document(text, source = text, scheme = 'file') {
  diskText = source;
  return {
    uri: { scheme },
    getText: () => text,
    positionAt(offset) {
      const before = text.slice(0, offset);
      const lines = before.split(/\r?\n/);
      return new Position(lines.length - 1, lines[lines.length - 1].length);
    },
  };
}

async function format(text, options = { tabSize: 4, insertSpaces: true }, source = text, scheme = 'file') {
  return formattingProvider.provideDocumentFormattingEdits(document(text, source, scheme), options);
}

async function run() {
  const edits = await format('Dictionary D\n{\nCategorical  x;\n};');
  assert.strictEqual(edits.length, 1, 'a changed document gets one edit');
  assert.strictEqual(edits[0].newText, 'Dictionary D\n{\n           Categorical x;\n};');
  assert.deepStrictEqual(edits[0].range.start, new Position(0, 0));
  assert.deepStrictEqual(edits[0].range.end, new Position(3, 2));

  const tabEdits = await format('Dictionary D\n{\n\tCategorical x;\n};', { tabSize: 2, insertSpaces: false });
  assert.strictEqual(tabEdits[0].newText, 'Dictionary D\n{\n         Categorical x;\n};',
    'indentation uses spaces even when the editor requests tabs');

  const incomplete = await format('Dictionary D\n{\nCategorical x\n};');
  assert.strictEqual(incomplete.length, 1, 'validation errors do not prevent formatting');

  const unchanged = await format('Dictionary D\n{\n           Categorical x;\n};');
  assert.deepStrictEqual(unchanged, [], 'an already formatted document gets no edits');

  const longExpression = 'Dictionary D\n{\nNumerical x = Sum(firstOperand, secondOperand, thirdOperand);\n};';
  const defaultWidth = await format(longExpression);
  assert.strictEqual(defaultWidth[0].newText,
    'Dictionary D\n{\n           Numerical x = Sum(firstOperand, secondOperand, thirdOperand);\n};',
    'default width leaves a line shorter than 120 columns intact');
  maxLineLength = 50;
  const customWidth = await format(longExpression);
  assert.strictEqual(customWidth[0].newText,
    'Dictionary D\n{\n           Numerical x = Sum(firstOperand,\n'
    + '                             secondOperand,\n                             thirdOperand);\n};',
    'the configured width controls wrapping');
  maxLineLength = 45;
  const nested = await format('Dictionary D {\r\nNumerical x = Sum(12345678, Product(1,\r\n2)); // keep\r\n};');
  assert.ok(nested[0].newText.includes(`Product(1,\r\n${' '.repeat(37)}2)); // keep`));
  assert.deepStrictEqual(await format(nested[0].newText), [], 'nested calls need no second edit');
  maxLineLength = undefined;

  const unbalanced = await format('Dictionary D\n{\nCategorical x;');
  assert.deepStrictEqual(unbalanced, [], 'unbalanced braces get no edits');

  const editorText = 'Dictionary D\n{\nCategorical x = Copy("a\nb");\n};';
  const onDiskText = 'Dictionary D\n{\nCategorical x = Copy("a\rb");\n};';
  // Formatting must be withheld when an isolated disk CR makes editor offsets unreliable.
  const carriageReturn = await format(editorText, undefined, onDiskText);
  assert.deepStrictEqual(carriageReturn, [], 'isolated carriage returns on disk get no edits');

  console.log('KDIC formatting provider tests passed');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
