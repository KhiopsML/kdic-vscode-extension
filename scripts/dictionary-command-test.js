#!/usr/bin/env node
// Tests the VS Code dictionary-creation command and its publication flow.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const explorerMenus = require('../package.json').contributes.menus['explorer/context']
  .filter(item => item.command === 'kdic.createDictionaryFromFile');
const commandTitle = require('../package.json').contributes.commands
  .find(item => item.command === 'kdic.createDictionaryFromFile').title;
// Catch manifest drift separately from command behavior: both single- and multi-select entry points are public UI.
assert.strictEqual(commandTitle, 'Create Khiops Dictionary from Data');
const formatDetectionAction = 'SourceDataTable.DatabaseSpec.Data.DatabaseFormatDetector.DetectFileFormat';
assert.strictEqual(explorerMenus.length, 2);
assert.ok(explorerMenus.some(item => item.when.includes('!listMultiSelection')));
assert.ok(explorerMenus.some(item => item.when.includes('listMultiSelection')));
assert.ok(explorerMenus.every(item => item.when.includes('!explorerResourceIsFolder')));

async function main() {
  if (process.platform === 'win32') {
    console.log('Dictionary command mock tests skipped on Windows.');
    return;
  }
  // Keep every generated file and process marker isolated so the scenarios can assert exact cleanup and output.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kdic-command-test-'));
  const binary = path.join(root, 'mock-khiops');
  const marker = path.join(root, 'scenarios');
  const checked = path.join(root, 'version-checked');
  const one = path.join(root, 'one.txt');
  const two = path.join(root, 'two.txt');
  const otherDirectory = path.join(root, 'other');
  const multiSource = path.join(otherDirectory, 'part.csv');
  const uri = fsPath => ({ scheme: 'file', fsPath, toString: () => `file://${fsPath}` });
  let command;
  let active;
  let selectedFile;
  let confirmation;
  let binaryPath = binary;
  let mode = 'success';
  let opened;
  let shown;
  let openCalls = 0;
  let confirmationCalls = 0;
  const errors = [];
  const output = [];
  const actions = [];
  const progressMessages = [];
  let versionChecks = 0;
  let competingDestination;
  const vscode = {
    Uri: { file: uri },
    ProgressLocation: { Notification: 1 },
    commands: {
      registerCommand: (id, callback) => {
        assert.strictEqual(id, 'kdic.createDictionaryFromFile');
        command = callback;
        return { dispose() { } };
      },
      executeCommand: async (...args) => { actions.push(args); },
    },
    workspace: {
      getConfiguration: () => ({ get: () => binaryPath }),
      openTextDocument: async file => { opened = file; openCalls++; return { uri: file }; },
    },
    window: {
      get activeTextEditor() { return active && { document: { uri: active } }; },
      showOpenDialog: async () => selectedFile ? [selectedFile] : undefined,
      showWarningMessage: async () => { confirmationCalls++; return confirmation; },
      showErrorMessage: async message => { errors.push(message); return undefined; },
      withProgress: async (_options, run) => run({
        report: update => progressMessages.push(update.message),
      }),
      showTextDocument: async document => { shown = document.uri; },
    },
  };
  const channel = { appendLine: line => output.push(line), show() { } };

  fs.writeFileSync(one, 'a\tb\n1\t2\n');
  fs.writeFileSync(two, 'a\tb\n1\t2\n');
  fs.mkdirSync(otherDirectory);
  fs.writeFileSync(multiSource, 'a\tb\n1\t2\n');
  // This executable records Khiops scenarios and can independently fail generation or the final combined check.
  fs.writeFileSync(binary, `#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
if (!fs.existsSync(${JSON.stringify(checked)})) {
  console.log('error : Version was not checked before the batch run');
  process.exit(1);
}
const scenario = fs.readFileSync(process.argv[4], 'utf8');
fs.appendFileSync(${JSON.stringify(marker)}, JSON.stringify(scenario) + '\\n');
if (scenario.includes('ClassManagement.OpenFile')) {
  if (process.env.KDIC_COMMAND_MODE === 'inconclusive') { console.error('check interrupted'); process.exitCode = 1; }
  if (process.env.KDIC_COMMAND_MODE === 'duplicate') console.log('error : duplicate dictionary name');
  return;
}
const source = scenario.split('\\n').find(line => line.startsWith('SourceDataTable.DatabaseSpec.Data.DatabaseName ')).slice('SourceDataTable.DatabaseSpec.Data.DatabaseName '.length);
const failures = JSON.parse(process.env.KDIC_COMMAND_FAILURES || '[]');
const target = scenario.split('\\n').find(line => line.startsWith('ClassFileName ')).slice('ClassFileName '.length);
if (process.env.KDIC_COMMAND_MODE === 'error' || failures.includes(source)) console.log('Khiops.log\\terror : mock creation error');
else {
  const name = process.env.KDIC_COMMAND_MODE === 'duplicate' ? 'Same' : path.parse(source).name;
  fs.writeFileSync(target, '#Khiops 11.0.3-a.0\\n// ' + path.basename(source) + '\\nDictionary ' + name + ' { Categorical value; };\\n');
}
`, { mode: 0o755 });

  // Register against a small VS Code API double; restore Node's loader before executing the command.
  const originalLoad = Module._load;
  try {
    Module._load = function (request, ...args) {
      return request === 'vscode' ? vscode : originalLoad.call(this, request, ...args);
    };
    require('../out/dictionary-creation').registerDictionaryCreation({ subscriptions: [] }, {
      output: channel,
      trace: () => { },
      checkVersion: async found => {
        assert.strictEqual(found, binary);
        versionChecks++;
        fs.writeFileSync(checked, '');
        if (competingDestination) { fs.writeFileSync(competingDestination, 'other writer', { flag: 'wx' }); }
      },
    });
  } finally {
    Module._load = originalLoad;
  }
  const count = () => fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim().split('\n').length : 0;
  const scenarios = () => fs.existsSync(marker)
    ? fs.readFileSync(marker, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
    : [];
  const scenario = () => scenarios().at(-1);
  const run = async (...args) => {
    if (fs.existsSync(checked)) { fs.unlinkSync(checked); }
    process.env.KDIC_COMMAND_MODE = mode;
    await command(...args);
  };
  const previousMode = process.env.KDIC_COMMAND_MODE;
  const previousFailures = process.env.KDIC_COMMAND_FAILURES;
  try {
    // Cover both explicit file selection and the active-editor shortcut before testing cancellation.
    active = uri(two);
    await run(uri(one));
    assert.strictEqual(shown.fsPath, path.join(root, 'one.kdic'));
    assert.match(scenario(), /DatabaseName .*one\.txt/);
    assert.ok(scenario().includes(formatDetectionAction));
    assert.strictEqual(versionChecks, 1);

    await run();
    assert.strictEqual(opened.fsPath, path.join(root, 'two.kdic'));
    assert.match(scenario(), /DatabaseName .*two\.txt/);
    assert.ok(scenario().includes(formatDetectionAction));
    assert.strictEqual(versionChecks, 2);

    active = undefined;
    selectedFile = uri(one);
    confirmation = 'Replace';
    await run();
    assert.match(scenario(), /DatabaseName .*one\.txt/);
    let runs = count();
    let checks = versionChecks;
    selectedFile = undefined;
    await run();
    assert.strictEqual(count(), runs);
    assert.strictEqual(versionChecks, checks);

    active = uri(one);
    confirmation = undefined;
    const confirmationsBeforeDecline = confirmationCalls;
    await run();
    assert.strictEqual(count(), runs, 'Declining overwrite ran Khiops');
    assert.strictEqual(confirmationCalls, confirmationsBeforeDecline + 1);
    checks = versionChecks;

    await run({ scheme: 'untitled', fsPath: one });
    await run(uri(path.join(root, 'existing.kdic')));
    assert.strictEqual(count(), runs);
    assert.ok(errors.some(message => message.includes('local data file')));

    binaryPath = path.join(root, 'missing-khiops');
    await run(uri(one));
    assert.ok(errors.some(message => message.includes('Khiops was not found')));
    assert.strictEqual(count(), runs);
    assert.strictEqual(versionChecks, checks, 'Cancellation or invalid input checked the version');

    binaryPath = binary;
    mode = 'error';
    confirmation = 'Replace';
    const previous = fs.readFileSync(path.join(root, 'one.kdic'), 'utf8');
    await run(uri(one));
    assert.strictEqual(count(), ++runs);
    assert.strictEqual(fs.readFileSync(path.join(root, 'one.kdic'), 'utf8'), previous);
    assert.ok(errors.some(message => message.includes('mock creation error')));
    assert.ok(output.some(line => line.includes('mock creation error')));
    assert.deepStrictEqual(actions, []);

    // A batch publishes one combined result only after its final open/check scenario succeeds.
    mode = 'success';
    confirmation = 'Replace';
    runs = count();
    const checksBeforeBatch = versionChecks;
    await run(uri(one), [uri(one), uri(multiSource)]);
    assert.strictEqual(count(), runs + 3);
    assert.strictEqual(versionChecks, checksBeforeBatch + 1);
    assert.strictEqual(shown.fsPath, path.join(root, 'dictionary.kdic'));
    const batchScenarios = scenarios().slice(-3);
    assert.match(batchScenarios[2], /ClassManagement\.OpenFile/);
    assert.match(batchScenarios[0], /DatabaseName .*one\.txt/);
    assert.ok(batchScenarios[0].includes(formatDetectionAction));
    assert.match(batchScenarios[1], /DatabaseName .*part\.csv/);
    assert.ok(batchScenarios[1].includes(formatDetectionAction));
    assert.deepStrictEqual(progressMessages.slice(-2), [
      'Creating dictionary from one.txt', 'Creating dictionary from part.csv',
    ]);
    let combined = fs.readFileSync(shown.fsPath, 'utf8');
    assert.match(combined, /^#Khiops 11\.0\.3-a\.0\n/);
    assert.strictEqual((combined.match(/^#Khiops .+$/gm) ?? []).length, 1);
    assert.ok(combined.indexOf('// one.txt') < combined.indexOf('// part.csv'));

    // A failed source is reported but does not discard independent successful sources.
    process.env.KDIC_COMMAND_FAILURES = JSON.stringify([multiSource]);
    runs = count();
    const errorCount = errors.length;
    const confirmationsBeforePartial = confirmationCalls;
    const opensBeforePartial = openCalls;
    await run(uri(one), [uri(one), uri(multiSource)]);
    assert.strictEqual(count(), runs + 3);
    assert.match(scenario(), /ClassManagement\.OpenFile/);
    assert.strictEqual(confirmationCalls, confirmationsBeforePartial + 1);
    assert.strictEqual(openCalls, opensBeforePartial + 1);
    assert.ok(errors.length > errorCount);
    assert.ok(errors.at(-1).includes('part.csv'));
    combined = fs.readFileSync(path.join(root, 'dictionary.kdic'), 'utf8');
    assert.ok(combined.includes('// one.txt'));
    assert.ok(!combined.includes('// part.csv'));

    // If every source fails, preserve both the pre-existing file and the editor's current document.
    process.env.KDIC_COMMAND_FAILURES = JSON.stringify([one, multiSource]);
    runs = count();
    const previousCombined = fs.readFileSync(path.join(root, 'dictionary.kdic'), 'utf8');
    const previouslyShown = shown.fsPath;
    const confirmationsBeforeTotalFailure = confirmationCalls;
    const opensBeforeTotalFailure = openCalls;
    const errorsBeforeTotalFailure = errors.length;
    await run(uri(one), [uri(one), uri(multiSource)]);
    assert.strictEqual(count(), runs + 2);
    assert.strictEqual(confirmationCalls, confirmationsBeforeTotalFailure + 1);
    assert.strictEqual(openCalls, opensBeforeTotalFailure);
    assert.strictEqual(fs.readFileSync(path.join(root, 'dictionary.kdic'), 'utf8'), previousCombined);
    assert.strictEqual(shown.fsPath, previouslyShown);
    assert.ok(errors.length > errorsBeforeTotalFailure);
    assert.ok(errors.at(-1).includes('one.txt') && errors.at(-1).includes('part.csv'));

    process.env.KDIC_COMMAND_FAILURES = '[]';
    runs = count();
    const confirmationsBeforeBatch = confirmationCalls;
    const checksBeforeFinalBatch = versionChecks;
    await run(uri(one), [uri(one), uri(multiSource)]);
    assert.strictEqual(count(), runs + 3, 'Automatic detection blocked a valid batch');
    assert.strictEqual(confirmationCalls, confirmationsBeforeBatch + 1);
    assert.strictEqual(versionChecks, checksBeforeFinalBatch + 1);

    // A rejected or inconclusive combined check must never publish or open the staged output.
    for (const [failure, detail] of [['duplicate', 'duplicate dictionary name'], ['inconclusive', 'check interrupted']]) {
      mode = failure;
      const before = openCalls;
      const original = fs.readFileSync(shown.fsPath);
      await run(uri(one), [uri(one), uri(two)]);
      assert.strictEqual(openCalls, before);
      assert.deepStrictEqual(fs.readFileSync(shown.fsPath), original);
      assert.match(errors.at(-1), /combined dictionary/i);
      assert.ok(output.some(line => line.includes(detail)));
    }
    mode = 'success';
    confirmation = undefined;
    const beforeCancel = versionChecks;
    const saved = fs.readFileSync(shown.fsPath);
    await run(uri(one), [uri(one), uri(two)]);
    assert.strictEqual(versionChecks, beforeCancel);
    assert.deepStrictEqual(fs.readFileSync(shown.fsPath), saved);

    runs = count();
    await run(uri(one), [uri(one), uri(path.join(root, 'existing.kdic'))]);
    assert.strictEqual(count(), runs);

    // Create a competing destination during the version probe to exercise the publication race deterministically.
    const conflicts = [];
    for (const [name, selection] of [['one.kdic', [uri(one)]], ['dictionary.kdic', [uri(one), uri(two)]]]) {
      competingDestination = path.join(root, name);
      fs.unlinkSync(competingDestination);
      const before = openCalls;
      const reported = errors.length;
      await run(uri(one), selection);
      conflicts.push([name, fs.readFileSync(competingDestination, 'utf8') === 'other writer',
        openCalls - before, errors.slice(reported).some(message => message.includes(name) && /exist/i.test(message))]);
    }
    assert.deepStrictEqual(conflicts, [['one.kdic', true, 0, true], ['dictionary.kdic', true, 0, true]]);
  } finally {
    if (previousMode === undefined) { delete process.env.KDIC_COMMAND_MODE; }
    else { process.env.KDIC_COMMAND_MODE = previousMode; }
    if (previousFailures === undefined) { delete process.env.KDIC_COMMAND_FAILURES; }
    else { process.env.KDIC_COMMAND_FAILURES = previousFailures; }
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log('Dictionary command mock tests passed.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
