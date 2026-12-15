# Tasks

## 1. Batch dictionary building

- [x] 1.1 Add isolated sequential builds for multiple sources, retain one generated `#Khiops <version>` preamble at the start of combined outputs, and atomically publish successful dictionary contents in selection order; verify mixed-success, no output after total failure, destination preservation, and cleanup with `node scripts/dictionary-creation-test.js`.

## 2. Explorer multi-selection workflow

- [x] 2.1 Enable the Explorer command for eligible multi-selections, normalize and validate its selected resources, and choose `dictionary.kdic` beside the first source while preserving the single-file path; verify compilation and command behavior with `npm run compile && node scripts/dictionary-command-test.js`.
- [x] 2.2 Ask and record each source's header choice before running Khiops, confirm the combined destination once, continue after per-source failures, report aggregated errors, and open the output only when at least one source succeeds; verify cancellation, per-source options, mixed-success and all-failure behavior with `node scripts/dictionary-command-test.js`.
- [x] 2.3 Update `README.md` and `README.extension.md` to document Explorer multi-selection, per-file header choices, partial failures, the output location, and the absence of an output when all sources fail; verify the descriptions match the specification.

## 3. Integration validation

- [x] 3.1 Run `npm test` and `openspec validate create-dictionary-from-multiple-files --strict`; verify the test suite passes and all change artifacts validate.
