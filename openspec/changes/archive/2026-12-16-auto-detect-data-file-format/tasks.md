# Tasks

## 1. Native format detection

- [x] 1.1 Replace explicit header and separator settings in the shared builder scenario with Khiops Detect File Format before `BuildClassDef`; update `scripts/dictionary-creation-test.js` to verify detector action order, then run `npm run compile && node scripts/dictionary-creation-test.js`.
- [x] 1.2 Cover detector errors in builder tests: verify a failed single-source detection preserves the destination and a failed multi-file source is reported while successful sources are still published; run `node scripts/dictionary-creation-test.js`.

## 2. Remove manual format prompts

- [x] 2.1 Remove header and separator prompts and their option plumbing from single- and multi-file command flows; update command and host tests to verify per-source detection, then run `npm run compile && node scripts/dictionary-command-test.js` and the VS Code host tests.
- [x] 2.2 Update `README.md` and `README.extension.md` to describe automatic detection and its failure behavior; verify both descriptions match the spec.

## 3. End-to-end validation

- [x] 3.1 Verify the scenario with a Khiops binary using sources with and without headers and with different separators; confirm the generated dictionaries reflect the detected formats and detection failures do not publish output.
- [x] 3.2 Run `npm test` and `openspec validate auto-detect-data-file-format --strict`; verify tests pass and all change artifacts validate.
