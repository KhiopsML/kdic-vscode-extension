# Tasks

## 1. Core formatter

- [x] 1.1 Align declaration types with and without `Unused`, separate leading `//` comment groups, and emit spaces-only indentation using `tabSize`; add focused formatter tests and verify with `npm run compile && node scripts/kdic-formatter-test.js`.
- [x] 1.2 Wrap overlong non-`Structure` derivations at safe operand boundaries with continuations aligned under the first operand, preserving existing breaks and indivisible operands; test nested calls, quoted commas, `Structure` exemption, and idempotence, update the formatting description in `README.md`, and verify with `npm run compile && node scripts/kdic-formatter-test.js`.

## 2. VS Code integration

- [x] 2.1 Add `kdic.formatting.maxLineLength` with a default of 120, pass it and `tabSize` through the formatting provider, test default and custom settings plus spaces-only output when `insertSpaces` is false, update `README.extension.md`, and verify with `npm run compile && node scripts/kdic-formatting-provider-test.js`.

## 3. Integration verification

- [x] 3.1 Run `npm test` and `openspec validate "improve-kdic-formatting" --strict`; verify all tests pass and the change artifacts validate without warnings.
