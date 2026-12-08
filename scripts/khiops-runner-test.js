#!/usr/bin/env node
'use strict';

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function main() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kdic-runner-test-'));
  const platform = process.platform;
  const execFile = cp.execFile;
  const runnerPath = require.resolve('../out/khiops-runner');
  const error = new Error('mock failure');
  let invocation;
  try {
    cp.execFile = (binary, args, options, callback) => {
      invocation = { binary, args, options };
      callback(error, 'Khiops.log\terror : mock error\n', 'stderr\n');
    };
    for (const testPlatform of ['win32', 'linux']) {
      Object.defineProperty(process, 'platform', { value: testPlatform });
      delete require.cache[runnerPath];
      const { execKhiops } = require(runnerPath);
      Object.defineProperty(process, 'platform', { value: platform });

      const result = await execKhiops('mock-khiops', directory, 'scenario text', 1234, () => {});
      assert.deepStrictEqual(invocation.args, ['-b', '-i', path.join(directory, 'scenario.prm'), '-e', '/dev/stdout']);
      assert.strictEqual(invocation.binary, 'mock-khiops');
      assert.strictEqual(invocation.options.timeout, 1234);
      assert.strictEqual(fs.readFileSync(path.join(directory, 'scenario.prm'), 'utf8'), 'scenario text');
      assert.deepStrictEqual(fs.readdirSync(directory), ['scenario.prm']);
      assert.strictEqual(result.output, 'Khiops.log\terror : mock error\nstderr\n');
      assert.strictEqual(result.error, error);
    }
  } finally {
    Object.defineProperty(process, 'platform', { value: platform });
    cp.execFile = execFile;
    delete require.cache[runnerPath];
    fs.rmSync(directory, { recursive: true, force: true });
  }
  console.log('Khiops runner tests passed.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
