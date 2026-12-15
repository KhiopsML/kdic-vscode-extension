# Tasks

## 1. Khiops scenario support

- [x] 1.1 Verify the scenario setting name and encoding for tabulation, `S` (space), `;`, `,` and another character against Khiops; record the exact accepted values before implementing serialization.
- [x] 1.2 Carry the separator in per-source builder options and serialize non-default values before `BuildClassDef`; omit the setting for tabulation, and extend `scripts/dictionary-creation-test.js` to cover the default and custom values. Verify with `npm run compile && node scripts/dictionary-creation-test.js` and a run against Khiops.

## 2. Separator prompts

- [x] 2.1 Add the single-source separator input after the header choice; map empty Return to tabulation, accept `S` and one-character values, reject longer values, and treat dismissal as cancellation. Extend `scripts/dictionary-command-test.js` to verify these cases and that cancellation starts no run; verify with `node scripts/dictionary-command-test.js`.
- [x] 2.2 Collect and pass independent header and separator choices for every source before starting a multi-file run; test per-source separators and cancellation before any run in `scripts/dictionary-command-test.js`, and document the prompts and Return default in `README.md` and `README.extension.md`.

## 3. Integration validation

- [x] 3.1 Run `npm test` and `openspec validate configure-dictionary-field-separator --strict`; verify the test suite passes and all change artifacts validate.
