#!/usr/bin/env node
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
assert.strictEqual(commandTitle, 'Create Khiops Dictionary from Data');
assert.strictEqual(explorerMenus.length, 2);
assert.ok(explorerMenus.some(item => item.when.includes('!listMultiSelection')));
assert.ok(explorerMenus.some(item => item.when.includes('listMultiSelection')));
assert.ok(explorerMenus.every(item => item.when.includes('!explorerResourceIsFolder')));

async function main() {
  if (process.platform === 'win32') {
    console.log('Dictionary command mock tests skipped on Windows.');
    return;
  }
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
  let header;
  let headerChoices;
  let fieldSeparator = '';
  let fieldSeparatorChoices;
  const separatorValidationMessages = [];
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
  const vscode = {
    Uri: { file: uri },
    ProgressLocation: { Notification: 1 },
    commands: {
      registerCommand: (id, callback) => {
        assert.strictEqual(id, 'kdic.createDictionaryFromFile');
        command = callback;
        return { dispose() {} };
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
      showQuickPick: async choices => {
        const choice = headerChoices === undefined ? header : headerChoices.shift();
        if (headerChoices?.length === 0) { headerChoices = undefined; }
        return choice === undefined ? undefined : choices.find(item => item.headerLineUsed === choice);
      },
      showInputBox: async options => {
        let value = fieldSeparatorChoices === undefined ? fieldSeparator : fieldSeparatorChoices.shift();
        while (value !== undefined) {
          const validation = await options.validateInput(value);
          if (!validation) {
            if (fieldSeparatorChoices?.length === 0) { fieldSeparatorChoices = undefined; }
            return value;
          }
          separatorValidationMessages.push(validation);
          value = fieldSeparatorChoices?.shift();
        }
        if (fieldSeparatorChoices?.length === 0) { fieldSeparatorChoices = undefined; }
        return undefined;
      },
      showWarningMessage: async () => { confirmationCalls++; return confirmation; },
      showErrorMessage: async message => { errors.push(message); return undefined; },
      withProgress: async (_options, run) => run({
        report: update => progressMessages.push(update.message),
      }),
      showTextDocument: async document => { shown = document.uri; },
    },
  };
  const channel = { appendLine: line => output.push(line), show() {} };

  fs.writeFileSync(one, 'a\tb\n1\t2\n');
  fs.writeFileSync(two, 'a\tb\n1\t2\n');
  fs.mkdirSync(otherDirectory);
  fs.writeFileSync(multiSource, 'a\tb\n1\t2\n');
  fs.writeFileSync(binary, `#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
if (!fs.existsSync(${JSON.stringify(checked)})) {
  console.log('error : Version was not checked before the batch run');
  process.exit(1);
}
const scenario = fs.readFileSync(process.argv[4], 'utf8');
fs.appendFileSync(${JSON.stringify(marker)}, JSON.stringify(scenario) + '\\n');
const source = scenario.split('\\n').find(line => line.startsWith('SourceDataTable.DatabaseSpec.Data.DatabaseName ')).slice('SourceDataTable.DatabaseSpec.Data.DatabaseName '.length);
const failures = JSON.parse(process.env.KDIC_COMMAND_FAILURES || '[]');
const target = scenario.split('\\n').find(line => line.startsWith('ClassFileName ')).slice('ClassFileName '.length);
if (process.env.KDIC_COMMAND_MODE === 'error' || failures.includes(source)) console.log('Khiops.log\\terror : mock creation error');
else fs.writeFileSync(target, '#Khiops 11.0.3-a.0\\n// ' + path.basename(source) + '\\nDictionary Mock { Categorical value; };\\n');
`, { mode: 0o755 });

  const originalLoad = Module._load;
  try {
    Module._load = function(request, ...args) {
      return request === 'vscode' ? vscode : originalLoad.call(this, request, ...args);
    };
    require('../out/dictionary-creation').registerDictionaryCreation({ subscriptions: [] }, {
      output: channel,
      trace: () => {},
      checkVersion: async found => {
        assert.strictEqual(found, binary);
        versionChecks++;
        fs.writeFileSync(checked, '');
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
    active = uri(two);
    header = true;
    await run(uri(one));
    assert.strictEqual(shown.fsPath, path.join(root, 'one.kdic'));
    assert.match(scenario(), /HeaderLineUsed true/);
    assert.match(scenario(), /DatabaseName .*one\.txt/);
    assert.ok(!scenario().includes('FieldSeparator'));
    assert.strictEqual(versionChecks, 1);

    header = false;
    await run();
    assert.strictEqual(opened.fsPath, path.join(root, 'two.kdic'));
    assert.match(scenario(), /HeaderLineUsed false/);
    assert.match(scenario(), /DatabaseName .*two\.txt/);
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
    header = undefined;
    await run();
    assert.strictEqual(count(), runs);
    header = true;
    confirmation = undefined;
    await run();
    assert.strictEqual(count(), runs);

    confirmation = 'Replace';
    fieldSeparatorChoices = ['||', 'S'];
    const beforeCustomSeparator = count();
    await run(uri(one));
    assert.strictEqual(count(), beforeCustomSeparator + 1);
    assert.match(scenario(), /FieldSeparator S/);
    assert.ok(separatorValidationMessages.some(message => message.includes('one character')));

    fieldSeparatorChoices = [' '];
    await run(uri(one));
    assert.match(scenario(), /FieldSeparator S/);

    fieldSeparatorChoices = [undefined];
    runs = count();
    const confirmationsBeforeSeparatorCancel = confirmationCalls;
    await run(uri(one));
    assert.strictEqual(count(), runs);
    assert.strictEqual(confirmationCalls, confirmationsBeforeSeparatorCancel);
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

    mode = 'success';
    confirmation = 'Replace';
    headerChoices = [true, false];
    fieldSeparatorChoices = ['|', ';'];
    runs = count();
    const checksBeforeBatch = versionChecks;
    await run(uri(one), [uri(one), uri(multiSource)]);
    assert.strictEqual(count(), runs + 2);
    assert.strictEqual(versionChecks, checksBeforeBatch + 1);
    assert.strictEqual(shown.fsPath, path.join(root, 'dictionary.kdic'));
    const batchScenarios = scenarios().slice(-2);
    assert.match(batchScenarios[0], /DatabaseName .*one\.txt/);
    assert.match(batchScenarios[0], /HeaderLineUsed true/);
    assert.ok(batchScenarios[0].includes('FieldSeparator |'));
    assert.match(batchScenarios[1], /DatabaseName .*part\.csv/);
    assert.match(batchScenarios[1], /HeaderLineUsed false/);
    assert.ok(batchScenarios[1].includes('FieldSeparator ;'));
    assert.deepStrictEqual(progressMessages.slice(-2), [
      'Creating dictionary from one.txt', 'Creating dictionary from part.csv',
    ]);
    let combined = fs.readFileSync(shown.fsPath, 'utf8');
    assert.match(combined, /^#Khiops 11\.0\.3-a\.0\n/);
    assert.strictEqual((combined.match(/^#Khiops .+$/gm) ?? []).length, 1);
    assert.ok(combined.indexOf('// one.txt') < combined.indexOf('// part.csv'));

    process.env.KDIC_COMMAND_FAILURES = JSON.stringify([multiSource]);
    headerChoices = [true, false];
    fieldSeparatorChoices = ['|', ';'];
    runs = count();
    const errorCount = errors.length;
    const confirmationsBeforePartial = confirmationCalls;
    const opensBeforePartial = openCalls;
    await run(uri(one), [uri(one), uri(multiSource)]);
    assert.strictEqual(count(), runs + 2);
    assert.strictEqual(confirmationCalls, confirmationsBeforePartial + 1);
    assert.strictEqual(openCalls, opensBeforePartial + 1);
    assert.ok(errors.length > errorCount);
    assert.ok(errors.at(-1).includes('part.csv'));
    combined = fs.readFileSync(path.join(root, 'dictionary.kdic'), 'utf8');
    assert.ok(combined.includes('// one.txt'));
    assert.ok(!combined.includes('// part.csv'));

    process.env.KDIC_COMMAND_FAILURES = JSON.stringify([one, multiSource]);
    headerChoices = [true, false];
    fieldSeparatorChoices = ['|', ';'];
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
    headerChoices = [true, undefined];
    runs = count();
    const confirmationsBeforeCancel = confirmationCalls;
    const checksBeforeCancel = versionChecks;
    await run(uri(one), [uri(one), uri(multiSource)]);
    assert.strictEqual(count(), runs);
    assert.strictEqual(confirmationCalls, confirmationsBeforeCancel);
    assert.strictEqual(versionChecks, checksBeforeCancel);

    headerChoices = [true, false];
    fieldSeparatorChoices = ['|', undefined];
    runs = count();
    const batchConfirmationsBeforeSeparatorCancel = confirmationCalls;
    const batchChecksBeforeSeparatorCancel = versionChecks;
    await run(uri(one), [uri(one), uri(multiSource)]);
    assert.strictEqual(count(), runs);
    assert.strictEqual(confirmationCalls, batchConfirmationsBeforeSeparatorCancel);
    assert.strictEqual(versionChecks, batchChecksBeforeSeparatorCancel);

    headerChoices = undefined;
    runs = count();
    await run(uri(one), [uri(one), uri(path.join(root, 'existing.kdic'))]);
    assert.strictEqual(count(), runs);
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
