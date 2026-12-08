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
  const serialNoMpi = process.env._KHIOPS_SERIAL_NO_MPI;
  const runnerPath = require.resolve('../out/khiops-runner');
  const error = new Error('mock failure');
  let invocation;
  try {
    cp.execFile = (binary, args, options, callback) => {
      invocation = { binary, args, options };
      callback(error, 'Khiops.log\terror : mock error\n', 'stderr\n');
    };
    process.env._KHIOPS_SERIAL_NO_MPI = 'false';
    for (const testPlatform of ['win32', 'linux', 'darwin']) {
      Object.defineProperty(process, 'platform', { value: testPlatform });
      delete require.cache[runnerPath];
      const { execKhiops, findKhiopsBinary } = require(runnerPath);
      Object.defineProperty(process, 'platform', { value: platform });

      const result = await execKhiops('mock-khiops', directory, 'scenario text', 1234, () => {});
      assert.deepStrictEqual(invocation.args, ['-b', '-i', path.join(directory, 'scenario.prm'), '-e', '/dev/stdout']);
      assert.strictEqual(invocation.binary, 'mock-khiops');
      assert.strictEqual(invocation.options.timeout, 1234);
      assert.strictEqual(invocation.options.env._KHIOPS_SERIAL_NO_MPI, 'true');
      assert.strictEqual(invocation.options.env.KHIOPS_PROC_NUMBER, '1');
      assert.strictEqual(fs.readFileSync(path.join(directory, 'scenario.prm'), 'utf8'), 'scenario text');
      assert.deepStrictEqual(fs.readdirSync(directory), ['scenario.prm']);
      assert.strictEqual(result.output, 'Khiops.log\terror : mock error\nstderr\n');
      assert.strictEqual(result.error, error);

      if (testPlatform === 'darwin') {
        const binary = path.join(directory, 'MODL_openmpi');
        fs.writeFileSync(binary, '');
        assert.strictEqual(findKhiopsBinary(directory, () => {}), binary);
        assert.strictEqual(findKhiopsBinary(binary, () => {}), binary);
        const traces = [];
        findKhiopsBinary('', message => traces.push(message));
        assert.ok(traces.includes('[Khiops] Trying: /Applications/Khiops.app/Contents/Resources/bin/MODL_openmpi'));
      }
    }
  } finally {
    Object.defineProperty(process, 'platform', { value: platform });
    if (serialNoMpi === undefined) { delete process.env._KHIOPS_SERIAL_NO_MPI; }
    else { process.env._KHIOPS_SERIAL_NO_MPI = serialNoMpi; }
    cp.execFile = execFile;
    delete require.cache[runnerPath];
    fs.rmSync(directory, { recursive: true, force: true });
  }
  console.log('Khiops runner tests passed.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
