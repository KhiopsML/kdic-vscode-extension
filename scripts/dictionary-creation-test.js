#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  buildCreationScenario, createDictionary, createDictionaries, dictionaryPathFor, fieldSeparatorProblem,
} = require('../out/dictionary-builder');

for (const [source, expected] of [
  ['Adult.txt', 'Adult.kdic'],
  ['my.data.csv', 'my.data.kdic'],
  ['census', 'census.kdic'],
]) {
  assert.strictEqual(dictionaryPathFor(path.join('data', source)), path.join('data', expected));
}

for (const header of [true, false]) {
  const scenario = buildCreationScenario(
    '/data with spaces/my data.txt', '/tmp with spaces/result.kdic', { headerLineUsed: header, fieldSeparator: '' },
  );
  const lines = scenario.split('\n');
  assert.ok(lines.includes('SourceDataTable.DatabaseSpec.Data.DatabaseName /data with spaces/my data.txt'));
  assert.ok(lines.includes('ClassFileName /tmp with spaces/result.kdic'));
  assert.ok(lines.indexOf(`SourceDataTable.DatabaseSpec.Data.HeaderLineUsed ${header}`) < lines.indexOf('BuildClassDef'));
  assert.ok(lines.includes(`SourceDataTable.DatabaseSpec.Data.HeaderLineUsed ${header}`));
  assert.ok(!lines.some(line => line.startsWith('SourceDataTable.DatabaseSpec.Data.FieldSeparator ')));
}

for (const [fieldSeparator, scenarioValue] of [['S', 'S'], [' ', 'S'], [';', ';'], [',', ','], ['|', '|']]) {
  const scenario = buildCreationScenario('/source.txt', '/result.kdic', { headerLineUsed: true, fieldSeparator });
  const lines = scenario.split('\n');
  const setting = `SourceDataTable.DatabaseSpec.Data.FieldSeparator ${scenarioValue}`;
  assert.ok(lines.includes(setting));
  assert.ok(lines.indexOf(setting) < lines.indexOf('BuildClassDef'));
}

for (const separator of ['', 'S', ' ', ';', ',', '|']) {
  assert.strictEqual(fieldSeparatorProblem(separator), undefined);
}
for (const separator of ['ab', '\n', '\r']) {
  assert.ok(fieldSeparatorProblem(separator));
}

async function testCreation() {
  if (process.platform === 'win32') { return; }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kdic-builder-test-'));
  const tmp = path.join(root, 'tmp');
  const binary = path.join(root, 'mock-khiops');
  const marker = path.join(root, 'runs');
  const source = path.join(root, 'source.txt');
  const secondSource = path.join(root, 'second.txt');
  const thirdSource = path.join(root, 'third.txt');
  const destination = path.join(root, 'source.kdic');
  const oldTmpdir = process.env.TMPDIR;
  const oldMode = process.env.KDIC_TEST_MODE;
  const oldFailures = process.env.KDIC_TEST_FAILURES;
  fs.mkdirSync(tmp);
  fs.writeFileSync(source, 'a\tb\n1\t2\n');
  fs.writeFileSync(secondSource, 'a\tb\n3\t4\n');
  fs.writeFileSync(thirdSource, 'a\tb\n5\t6\n');
  fs.writeFileSync(binary, `#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const scenario = fs.readFileSync(process.argv[4], 'utf8');
const source = scenario.split('\\n').find(line => line.startsWith('SourceDataTable.DatabaseSpec.Data.DatabaseName ')).slice('SourceDataTable.DatabaseSpec.Data.DatabaseName '.length);
const separatorPrefix = 'SourceDataTable.DatabaseSpec.Data.FieldSeparator ';
const fieldSeparator = scenario.split('\\n').find(line => line.startsWith(separatorPrefix))?.slice(separatorPrefix.length) || '';
const failures = JSON.parse(process.env.KDIC_TEST_FAILURES || '[]');
fs.appendFileSync(${JSON.stringify(marker)}, JSON.stringify({ source, fieldSeparator }) + '\\n');
const target = scenario.split('\\n').find(line => line.startsWith('ClassFileName ')).slice('ClassFileName '.length);
const mode = process.env.KDIC_TEST_MODE;
if (mode !== 'missing') fs.writeFileSync(target, '#Khiops 11.0.3-a.0\\nDictionary Mock { Categorical value; }; // ' + path.basename(source) + '\\n');
if (mode === 'error0' || mode === 'error1' || failures.includes(source)) console.log('Khiops.log\\terror : mock error');
if (mode === 'error1' || mode === 'exit1') process.exitCode = 1;
`, { mode: 0o755 });
  process.env.TMPDIR = tmp;

  const run = (src = source, dest = destination, fieldSeparator = '') => createDictionary({
    binary, source: src, destination: dest, headerLineUsed: true, fieldSeparator, trace: () => {},
  });
  const assertClean = () => {
    assert.deepStrictEqual(fs.readdirSync(tmp), []);
    assert.ok(!fs.readdirSync(root).some(name => name.startsWith('.kdic-create-')));
  };
  try {
    process.env.KDIC_TEST_MODE = 'success';
    const success = await run();
    assert.strictEqual(success.ok, true, success.reason);
    assert.match(fs.readFileSync(destination, 'utf8'), /Dictionary Mock/);
    assert.match(fs.readFileSync(destination, 'utf8'), /^#Khiops 11\.0\.3-a\.0/m);
    assertClean();

    for (const mode of ['error0', 'error1', 'exit1', 'missing']) {
      fs.writeFileSync(destination, 'original');
      process.env.KDIC_TEST_MODE = mode;
      const result = await run();
      assert.strictEqual(result.ok, false, mode);
      if (mode.startsWith('error')) { assert.deepStrictEqual(result.errors, ['mock error']); }
      assert.strictEqual(fs.readFileSync(destination, 'utf8'), 'original', mode);
      assertClean();
    }

    const count = fs.readFileSync(marker, 'utf8');
    for (const [src, dest] of [[`${source}\nignored`, destination], [source, `${destination}\rignored`]]) {
      const result = await run(src, dest);
      assert.strictEqual(result.ok, false);
      assert.match(result.reason, /line feed/);
      assert.strictEqual(fs.readFileSync(marker, 'utf8'), count);
      assert.strictEqual(fs.readFileSync(destination, 'utf8'), 'original');
      assertClean();
    }

    const beforeInvalidSeparator = fs.readFileSync(marker, 'utf8');
    const invalidSeparator = await run(source, destination, '||');
    assert.strictEqual(invalidSeparator.ok, false);
    assert.match(invalidSeparator.reason, /one character/);
    assert.strictEqual(fs.readFileSync(marker, 'utf8'), beforeInvalidSeparator);
    assertClean();

    const sources = [
      { source, headerLineUsed: true, fieldSeparator: '|' },
      { source: secondSource, headerLineUsed: false, fieldSeparator: 'S' },
      { source: thirdSource, headerLineUsed: true, fieldSeparator: ';' },
    ];
    const combinedDestination = path.join(root, 'dictionary.kdic');
    process.env.KDIC_TEST_MODE = 'success';
    process.env.KDIC_TEST_FAILURES = JSON.stringify([secondSource]);
    const beforeBatch = fs.readFileSync(marker, 'utf8').trim().split('\n').length;
    const partial = await createDictionaries({ binary, sources, destination: combinedDestination, trace: () => {} });
    assert.strictEqual(partial.ok, true);
    if (partial.ok) {
      assert.deepStrictEqual(partial.failures.map(item => item.source), [secondSource]);
    }
    const batchRuns = fs.readFileSync(marker, 'utf8').trim().split('\n').slice(beforeBatch).map(JSON.parse);
    assert.deepStrictEqual(batchRuns.map(item => item.fieldSeparator), ['|', 'S', ';']);
    const combined = fs.readFileSync(combinedDestination, 'utf8');
    assert.match(combined, /^#Khiops 11\.0\.3-a\.0\n/);
    assert.strictEqual((combined.match(/^#Khiops .+$/gm) ?? []).length, 1);
    assert.ok(combined.indexOf('source.txt') < combined.indexOf('third.txt'));
    assert.ok(!combined.includes('second.txt'));
    assertClean();

    process.env.KDIC_TEST_FAILURES = JSON.stringify(sources.map(item => item.source));
    const failedDestination = path.join(root, 'failed-dictionary.kdic');
    const totalFailure = await createDictionaries({ binary, sources, destination: failedDestination, trace: () => {} });
    assert.strictEqual(totalFailure.ok, false);
    if (!totalFailure.ok) { assert.strictEqual(totalFailure.failures.length, sources.length); }
    assert.strictEqual(fs.existsSync(failedDestination), false);
    assertClean();

    fs.writeFileSync(failedDestination, 'original');
    const existingDestinationFailure = await createDictionaries({
      binary, sources, destination: failedDestination, trace: () => {},
    });
    assert.strictEqual(existingDestinationFailure.ok, false);
    assert.strictEqual(fs.readFileSync(failedDestination, 'utf8'), 'original');
    assertClean();

    const readonly = path.join(root, 'readonly');
    process.env.KDIC_TEST_FAILURES = '[]';
    fs.mkdirSync(readonly);
    fs.chmodSync(readonly, 0o555);
    try {
      process.env.KDIC_TEST_MODE = 'success';
      const result = await run(source, path.join(readonly, 'new.kdic'));
      assert.strictEqual(result.ok, false);
      assert.match(result.reason, /readonly/);
      assert.deepStrictEqual(fs.readdirSync(readonly), []);
      assertClean();
    } finally {
      fs.chmodSync(readonly, 0o755);
    }
  } finally {
    if (oldTmpdir === undefined) { delete process.env.TMPDIR; } else { process.env.TMPDIR = oldTmpdir; }
    if (oldMode === undefined) { delete process.env.KDIC_TEST_MODE; } else { process.env.KDIC_TEST_MODE = oldMode; }
    if (oldFailures === undefined) { delete process.env.KDIC_TEST_FAILURES; } else { process.env.KDIC_TEST_FAILURES = oldFailures; }
    fs.rmSync(root, { recursive: true, force: true });
  }
}

testCreation().then(() => console.log('Dictionary creation tests passed.'), error => {
  console.error(error);
  process.exitCode = 1;
});
