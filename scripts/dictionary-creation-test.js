#!/usr/bin/env node
// Tests dictionary generation, staging, and safe publication.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  buildCreationScenario, createDictionaries, dictionaryPathFor,
} = require('../out/dictionary-builder');

for (const [source, expected] of [
  ['Adult.txt', 'Adult.kdic'],
  ['my.data.csv', 'my.data.kdic'],
  ['census', 'census.kdic'],
]) {
  assert.strictEqual(dictionaryPathFor(path.join('data', source)), path.join('data', expected));
}

// The generated scenario must run format detection before dictionary construction and preserve paths with spaces.
const scenario = buildCreationScenario('/data with spaces/my data.txt', '/tmp with spaces/result.kdic');
const scenarioLines = scenario.split('\n');
const databaseNameLine = scenarioLines.indexOf(
  'SourceDataTable.DatabaseSpec.Data.DatabaseName /data with spaces/my data.txt',
);
const detectionLine = scenarioLines.indexOf(
  'SourceDataTable.DatabaseSpec.Data.DatabaseFormatDetector.DetectFileFormat',
);
const buildLine = scenarioLines.indexOf('BuildClassDef');
assert.ok(scenarioLines.includes('ClassFileName /tmp with spaces/result.kdic'));
assert.ok(databaseNameLine >= 0 && databaseNameLine < detectionLine && detectionLine < buildLine);

async function testCreation() {
  if (process.platform === 'win32') { return; }
  // The fake binary writes only to the runner's staging paths; its OpenFile mode checks the assembled output.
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
const mode = process.env.KDIC_TEST_MODE;
if (scenario.includes('ClassManagement.OpenFile')) {
  const file = /^ClassFileName (.+?) +\\/\\/ Dictionary file/m.exec(scenario)[1];
  const checked = fs.readFileSync(file, 'utf8');
  fs.appendFileSync(${JSON.stringify(marker)}, JSON.stringify({ checked }) + '\\n');
  const names = checked.match(/^Dictionary \\w+/gm);
  if (new Set(names).size !== names.length) console.log('error : duplicate dictionary name');
  if (mode === 'inconclusive') { console.error('load failed'); process.exitCode = 2; }
  return;
}
const source = scenario.split('\\n').find(line => line.startsWith('SourceDataTable.DatabaseSpec.Data.DatabaseName ')).slice('SourceDataTable.DatabaseSpec.Data.DatabaseName '.length);
const detectsFormat = scenario.includes('SourceDataTable.DatabaseSpec.Data.DatabaseFormatDetector.DetectFileFormat');
const failures = JSON.parse(process.env.KDIC_TEST_FAILURES || '[]');
const detectionFailed = failures.includes(source);
fs.appendFileSync(${JSON.stringify(marker)}, JSON.stringify({ source, detectsFormat }) + '\\n');
const target = scenario.split('\\n').find(line => line.startsWith('ClassFileName ')).slice('ClassFileName '.length);
const name = mode === 'duplicate' ? 'Same' : path.parse(source).name;
if (mode !== 'missing') fs.writeFileSync(target, '#Khiops 11.0.3-a.0\\nDictionary ' + name + ' { Categorical value; }; // ' + path.basename(source) + '\\n');
if (detectionFailed) console.log('Khiops.log\\terror : mock file-format detection failure');
else if (mode === 'error0' || mode === 'error1') console.log('Khiops.log\\terror : mock error');
if (mode === 'error1' || mode === 'exit1') process.exitCode = 1;
`, { mode: 0o755 });
  process.env.TMPDIR = tmp;

  const run = (src = source, dest = destination, publication = 'exclusive') => createDictionaries({
    binary, sources: [src], destination: dest, publication, trace: () => { },
  });
  const assertClean = () => {
    assert.deepStrictEqual(fs.readdirSync(tmp), []);
    assert.ok(!fs.readdirSync(root).some(name => name.startsWith('.kdic-create-')));
  };
  const runs = () => fs.readFileSync(marker, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  try {
    process.env.KDIC_TEST_FAILURES = '[]';
    process.env.KDIC_TEST_MODE = 'success';
    const success = await run();
    assert.strictEqual(success.ok, true, success.reason);
    assert.strictEqual(fs.readFileSync(destination, 'utf8'),
      '#Khiops 11.0.3-a.0\nDictionary source { Categorical value; }; // source.txt\n');
    assert.strictEqual(runs().length, 1);
    assert.strictEqual(runs().at(-1).detectsFormat, true);
    assertClean();

    // Both writers start together; exactly one may claim a destination created exclusively.
    const race = path.join(root, 'winner.kdic');
    const writers = [source, secondSource];
    const outcomes = await Promise.all(writers.map(file => run(file, race)));
    assert.strictEqual(outcomes.filter(result => result.ok).length, 1);
    const winner = writers[outcomes.findIndex(result => result.ok)];
    assert.match(outcomes.find(result => !result.ok).reason, /EEXIST/);
    assert.strictEqual(fs.readFileSync(race, 'utf8'),
      `#Khiops 11.0.3-a.0\nDictionary ${path.parse(winner).name} { Categorical value; }; // ${path.basename(winner)}\n`);
    assertClean();

    fs.writeFileSync(destination, 'protected');
    fs.chmodSync(destination, 0o444);
    try {
      assert.strictEqual((await run(source, destination, 'replace')).ok, false);
      assert.strictEqual(fs.readFileSync(destination, 'utf8'), 'protected');
      assertClean();
    } finally {
      fs.chmodSync(destination, 0o644);
    }

    fs.writeFileSync(destination, 'original');
    process.env.KDIC_TEST_FAILURES = JSON.stringify([source]);
    const detectionFailure = await run();
    assert.strictEqual(detectionFailure.ok, false);
    assert.strictEqual(detectionFailure.failures[0].reason, 'mock file-format detection failure');
    assert.strictEqual(fs.readFileSync(destination, 'utf8'), 'original');
    assert.strictEqual(runs().at(-1).detectsFormat, true);
    assertClean();

    process.env.KDIC_TEST_FAILURES = '[]';
    for (const mode of ['error0', 'error1', 'exit1', 'missing']) {
      fs.writeFileSync(destination, 'original');
      process.env.KDIC_TEST_MODE = mode;
      const result = await run();
      assert.strictEqual(result.ok, false, mode);
      if (mode.startsWith('error')) { assert.strictEqual(result.failures[0].reason, 'mock error'); }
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

    // Batch fixtures have distinct names so duplicate-name failures occur only in their dedicated mode.
    const sources = [source, secondSource, thirdSource];
    const combinedDestination = path.join(root, 'dictionary.kdic');
    const invalid = [];
    for (const mode of ['duplicate', 'inconclusive']) {
      process.env.KDIC_TEST_MODE = mode;
      for (const publication of ['exclusive', 'replace']) {
        if (publication === 'replace') { fs.writeFileSync(combinedDestination, 'original'); }
        const result = await createDictionaries({
          binary, sources, destination: combinedDestination, publication, trace: () => { },
        });
        const contents = fs.existsSync(combinedDestination) ? fs.readFileSync(combinedDestination, 'utf8') : undefined;
        invalid.push([mode, publication, result.ok, contents]);
        if (contents !== undefined) { fs.unlinkSync(combinedDestination); }
        assertClean();
      }
    }
    assert.deepStrictEqual(invalid, [
      ['duplicate', 'exclusive', false, undefined], ['duplicate', 'replace', false, 'original'],
      ['inconclusive', 'exclusive', false, undefined], ['inconclusive', 'replace', false, 'original'],
    ]);
    process.env.KDIC_TEST_MODE = 'success';
    // Individual source failures are recoverable if at least one generated dictionary remains valid.
    process.env.KDIC_TEST_FAILURES = JSON.stringify([secondSource]);
    const beforeBatch = fs.readFileSync(marker, 'utf8').trim().split('\n').length;
    const partial = await createDictionaries({
      binary, sources, destination: combinedDestination, publication: 'exclusive', trace: () => { },
    });
    assert.strictEqual(partial.ok, true);
    if (partial.ok) {
      assert.deepStrictEqual(partial.failures.map(item => item.source), [secondSource]);
      assert.strictEqual(partial.failures[0].reason, 'mock file-format detection failure');
    }
    const batchRuns = runs().slice(beforeBatch);
    assert.deepStrictEqual(batchRuns.slice(0, -1).map(item => item.detectsFormat), [true, true, true]);
    const combined = fs.readFileSync(combinedDestination, 'utf8');
    assert.strictEqual(batchRuns.at(-1).checked, combined);
    assert.match(combined, /^#Khiops 11\.0\.3-a\.0\n/);
    assert.strictEqual((combined.match(/^#Khiops .+$/gm) ?? []).length, 1);
    assert.ok(combined.indexOf('source.txt') < combined.indexOf('third.txt'));
    assert.ok(!combined.includes('second.txt'));
    assertClean();

    // No successful source means there is nothing to publish, even when replacing an approved destination.
    process.env.KDIC_TEST_FAILURES = JSON.stringify(sources);
    const failedDestination = path.join(root, 'failed-dictionary.kdic');
    const totalFailure = await createDictionaries({
      binary, sources, destination: failedDestination, publication: 'exclusive', trace: () => { },
    });
    assert.strictEqual(totalFailure.ok, false);
    if (!totalFailure.ok) { assert.strictEqual(totalFailure.failures.length, sources.length); }
    assert.strictEqual(fs.existsSync(failedDestination), false);
    assertClean();

    fs.writeFileSync(failedDestination, 'original');
    const existingDestinationFailure = await createDictionaries({
      binary, sources, destination: failedDestination, publication: 'replace', trace: () => { },
    });
    assert.strictEqual(existingDestinationFailure.ok, false);
    assert.strictEqual(fs.readFileSync(failedDestination, 'utf8'), 'original');
    assertClean();

    // A successful Khiops run must still report publication failures without leaving a partial destination.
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
