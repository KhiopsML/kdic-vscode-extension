# Tasks

## 1. Missing values and rule documentation

- [x] 1.1 Update `#Missing` completion documentation, numerical and categorical comparisons, logical and conditional rules, recoding, and numerical statistics against the branch; verify representative completion and hover output in `scripts/completion-test.js`, including missing equality, missing conditions, and ignored missing values.
- [x] 1.2 Update affected table and block statistics, selection, indexing, conversion, search, hash, text, vector, predictor, interpretation, and reinforcement rules against the branch; verify representative fallback and missing-value explanations in completion and hover tests.
- [x] 1.3 Update affected date, time, timestamp, and timestamp-TZ rule documentation for exact integers, fractional seconds, and invalid results; verify representative completion and hover output in the provider tests.
- [x] 1.4 Compare all 20 changed documentation pages and the three corrected signatures with the resulting catalogue; verify every applicable branch clarification is reflected without changing correct signatures or generalizing across exceptions.
- [x] 1.5 Update both READMEs and the changelog to distinguish the upcoming documentation from the published Khiops 11.0.2 reference; verify the statements do not claim that every installed runtime implements the upcoming behavior.

## 2. Integration verification

- [x] 2.1 Verify existing completion positions and validation remain unchanged for valid `#Missing` and invalid-result examples, and run `npm test`.
- [x] 2.2 Reread the changed modules and neighboring similar code, simplify as needed, and run `git diff --check`; if a validation check was changed, also run the corpus comparison and investigate any difference before accepting it.
