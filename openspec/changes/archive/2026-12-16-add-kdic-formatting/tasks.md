# Tasks

## 1. Core formatter

- [x] 1.1 Add a plain TypeScript formatter and focused tests for indentation, spacing, comment/token preservation, quoted delimiters, multiline derivations, idempotence, line endings, and unmatched braces; verify with `npm run compile && node scripts/kdic-formatter-test.js`.
- [x] 1.2 Document the formatter module in the project-structure tables in `README.md` and `.github/copilot-instructions.md`; verify both tables describe its role and that it has no VS Code dependency.

## 2. VS Code integration

- [x] 2.1 Register the `.kdic` document-formatting provider, pass through editor indentation settings, and guard files with isolated carriage returns; add mocked-provider tests for formatting, incomplete documents, and no-edit cases, then verify with `npm run compile && node scripts/kdic-formatting-provider-test.js`.
- [x] 2.2 Include the focused test scripts in `npm test` and update the user-facing feature lists in `README.md` and `README.extension.md`; verify the documented Format Document and format-on-save behavior matches the provider.

## 3. Integration verification

- [x] 3.1 Run `npm test` and `openspec validate "add-kdic-formatting" --strict`; verify all tests pass and the change's artifacts validate without warnings.
