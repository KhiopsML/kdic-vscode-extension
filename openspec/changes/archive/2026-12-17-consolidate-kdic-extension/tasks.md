# Tasks

Start with the existing parser, not separate fixes in its consumers. Keep each package independently reviewable. Reproduce each bug before fixing it, compile with `npm run compile` before testing compiled code, and land the relevant tests and documentation with each change.

The main sequence is 1 -> 2 -> 3 -> 4, then 5 and 6. Packages 7 and 8 are independent urgent fixes: neither needs to wait for the parser migration. Package 9 needs both. Finish with 10 and 11.

**One commit per numbered package, not per subtask.** For packages 1 through 10, finish each package, run its checks, mark its tasks complete and commit its changes, tests, documentation and checklist updates before starting the next package. Stop if a check or the commit fails. Keep the change open until package 11.

## 1. Characterize the language engine before refactoring

- [x] 1.1 Run `npm test` and `node scripts/smoke-test.js --expected corpus-expectations.json`. Record the revision, runtime, Khiops version, file count and exact differences, if any. Do not refresh expectations to hide differences.
- [x] 1.2 Fill gaps in the existing validator and completion tests for unfinished headers and keys, open calls, doubled and unfinished quotes, comments, active-line semicolons and declarations below the cursor. Verify the intended existing behavior passes before moving code; keep known defects for their correction packages.
- [x] 1.3 Measure validation, completion and formatting on representative small and large inputs, including completion just below and above 1,000,000 characters. For formatting include unindented `Numerical vN;` dictionaries of 4k, 8k, 16k and 24k variables and already formatted controls. Record inputs and medians of five warmed runs for later comparison.

## 2. Establish one document analysis without changing behavior

- [x] 2.1 Route `validate` and the existing `scanDocument` callers through one lexer, metadata and structure assembly path. Reuse the supplied document and retain source offsets, comments and significant-token indexing. Verify identical declaration, metadata and diagnostic locations with comments, escaped quotes and CRLF in the existing suites.
- [x] 2.2 Separate syntax issues from diagnostic publication. Remove the throwaway collector and cursor dependency from structure recognition. Check that moving the cursor changes only the intended unfinished-declaration diagnostic, never the declarations available to other consumers.
- [x] 2.3 Document the shared entry point and the validation pipeline at their owners. Run `npm test` and the exact corpus comparison from 1.1; require unchanged results before correcting behavior. Compare the validation timings with 1.3 and investigate regressions.

## 3. Unify declarations, blocks and built-in validation

- [x] 3.1 Verify spaced `VarKey`, adjacent and multiline block closings, multiline `CopyBlock`, a wrapped second declaration and phantom dictionary references against the installed Khiops. Record both process status and messages. Add regressions and invalid counterexamples to `scripts/validator-test.js`.
- [x] 3.2 Use actual headers for relation checks and dictionary-name completion instead of a raw-text inventory. Test comments, strings, metadata and quoted variables, forward and backquoted references, duplicates, ordering and partially typed headers. Remove the redundant extractor once both callers use structural names.
- [x] 3.3 Preserve member, closing brace, name and terminator positions for complete and incomplete blocks. Move member and tail checks to structural facts. Verify valid layouts pass and mixed types, individually derived members, malformed keys, unnamed blocks and missing terminators still produce correctly located errors.
- [x] 3.4 Distinguish a next declaration from junk after `;` using token boundaries. Retire superseded line patterns, depth tracking, masking and line sets as their last uses disappear. Verify trailing text, malformed declarations and genuinely unknown lines still receive the expected errors or warnings.
- [x] 3.5 Update the pipeline and grammar documentation. Run `node scripts/validator-test.js`, the provider tests and the corpus comparison. Investigate every change directly with Khiops; no new error on an accepted dictionary, and no inconclusive run treated as acceptance.

## 4. Share derivations, call syntax and scope resolution

- [x] 4.1 Expose variable and block derivation ranges in source order. Use them in rule validation instead of rediscovering `=` across the dictionary. Test metadata assignments, incomplete calls followed by unambiguous declarations or dictionaries, and valid multiline continuations. Verify recovery does not invent a scope or swallow the next identifiable statement.
- [x] 4.2 Extend the existing on-demand call parser with operand and separator positions, including unclassified operands. Check exact spans for nested and open calls, brackets, quoted separators, `"a" + "b"`, unknown rules and output mappings. Keep the nesting guard and distinguish an ordinary colon from a mapped output.
- [x] 4.3 Share input/output position, arity, expected type and resolved scope without conflating them. Test `BuildEntity(a, `, `BuildEntity(a : `, `EQ(a, 1, ` and `TableMean(unknown, ` alongside nested dots, multiple source tables and unverified rules. Run the validator, operand and corpus checks; preserve custom rule maps.
- [x] 4.4 Reproduce missed block references and repeated uses across variables and blocks in `scripts/khiops-validation-test.js`. Check what the installed Khiops actually reports separately from simulated messages. Resolve uses in source order with shared scopes and avoid rescanning from the start per message. Verify the n-th use, explicit lines, secondary and dotted scopes, fallback lines and timings for repeated errors.
- [x] 4.5 Document the distinction between syntax ranges and semantic resolution, including ambiguous scopes and incomplete calls. Verify validation and native location use the same derivation boundaries without building all call trees eagerly or retaining documents across requests.

## 5. Make completion a client of the language engine

- [x] 5.1 Reproduce missing outputs through the registered provider in `scripts/completion-test.js`, not just its helper. For `BuildEntity` after `:` and a subsequent comma, assert the actual target labels and absence of source variables, blocks, rules and `#Missing`. Cover a mapped `BuildGraph` relation and an ambiguous target.
- [x] 5.2 Replace the independent call scan and type gate with shared cursor context. Keep partial words, insertion ranges and suggestion rendering local. Verify a known type with unresolved scope, untyped inputs, exhausted signatures, nested dots, `#Missing`, comments and open backquotes through the provider.
- [x] 5.3 Encode inserted relation names. Verify `Table(` and `Entity(` exclude phantom names, handle spaces and escaped backquotes, and retain key completion in incomplete headers. Remove redundant lexical scans without losing the line-only fallback above 1,000,000 characters.
- [x] 5.4 Run the completion-context, operand-completion and provider suites, and compare with 1.3 on both sides of the cutoff. Add a host check for target completion and align both READMEs with the tested type filtering and output behavior.

## 6. Format from syntax, independently of semantic validation

- [x] 6.1 Add a width-45 nested `Sum`/`Product` regression and a long derivation after another declaration on the same line. Assert first-pass alignment, identical second output, token/comment preservation and no new validation error.
- [x] 6.2 Replace duplicate statement and operand recognition with shared ranges for the current text. Keep layout decisions and the final token/comment equivalence check in the formatter. Test unknown rules, `Structure`, block derivations, incomplete input, ambiguous braces and isolated carriage returns without requiring valid semantics.
- [x] 6.3 Separate indentation, wrapping and edit application. Use final operand columns without an unbounded retry loop. Verify `scripts/kdic-formatter-test.js` and `scripts/kdic-formatting-provider-test.js`, including CRLF, comments and no second edit.
- [x] 6.4 Assemble ordered replacement fragments once per phase. Repeat 1.3 on the same machine, including already formatted controls. Record the before/after table and verify the 24k edited case improves and doubling from 8k to 16k no longer approaches quadrupling. Document layout invariants, not machine-specific timings, in the formatter.

## 7. Prevent unapproved replacement (independent, urgent)

- [x] 7.1 In `scripts/dictionary-command-test.js`, create the destination during the version check for both one and multiple sources. Reproduce the overwrite deterministically without a timer; assert the competing bytes survive and no result opens.
- [x] 7.2 Pass the destination decision from `dictionary-creation.ts` to `dictionary-builder.ts` and publish exclusively when no replacement was approved. Test with two competing writers in a temporary directory: exactly one succeeds, and the other's failure leaves the winning bytes intact.
- [x] 7.3 Run both dictionary test scripts for cancellation, confirmed replacement, read-only destinations, conflict reporting and cleanup. Document the conflict behavior in both READMEs and check it against the command tests.

## 8. Distinguish rejection from failure to run (independent, urgent)

- [x] 8.1 Add cases in `scripts/khiops-runner-test.js` and `scripts/corpus-expectations-test.js` for setup failure, missing executable, timeout, unexplained nonzero exit, error at exit zero and clean empty output. Verify the first four are inconclusive, not accepted.
- [x] 8.2 Preserve and classify the native result in the existing runner and output parser. Update the diagnostics controller, corpus verdicts and host fixture selector together. Remove the elapsed-time guess; verify the two suites above and `scripts/khiops-validation-test.js` pass, including new and retained corpus entries.
- [x] 8.3 Extend the VS Code host tests to cover rejection, failed recheck, recovery and stale failures. Verify a current failure warns with debug off, does not clear prior diagnostics as a success, and does not block the next save. Update the READMEs and correct the native spec's obsolete limitations on failures and configuration changes.

## 9. Check combined creation before publishing (requires 7 and 8)

- [x] 9.1 Teach creation mocks to distinguish generation from loading a dictionary. Use distinct generated names for normal batches. Reproduce duplicate names and an inconclusive final check; verify both preserve an existing destination and leave an absent one absent.
- [x] 9.2 Share command preparation, generation and reporting without publishing intermediate dictionaries. Check the combined temporary file with Khiops before the one final publication. Run `scripts/dictionary-creation-test.js` and `scripts/dictionary-command-test.js` for exact single-source output, selection order, one version header, partial success, total failure, cancellation and cleanup.
- [x] 9.3 With real Khiops and temporary sources, compare `Sales.csv` + `Sales.tsv` with `Sales.csv` + `Margin.tsv`. Only the latter publishes and reloads cleanly. Verify this also works with save-time validation off. Document partial source failure versus invalid assembly in both READMEs.

## 10. Review the architecture and remove obsolete paths

- [x] 10.1 Review the migrated modules together: verify one owner for lexical rules, declarations, call boundaries and scope resolution. Separate shared syntax and semantics from validation in a mechanical move, update imports, JS callers and both module tables. Check a clean build, `npm test` and the corpus comparison without relying on stale compiled modules.
- [x] 10.2 Confirm usages in TypeScript and JS callers, then remove any remaining write-only metadata array and first index, constant masking flag, empty deactivation hook and duplicate built-in rule-map construction. Preserve custom test maps. Run `npm test` and verify activation and disposal in the host.
- [x] 10.3 Enable `noUnusedLocals`, `noUnusedParameters`, `allowUnreachableCode: false`, `noImplicitReturns` and `noFallthroughCasesInSwitch`. Verify `npm run compile` passes without suppressions. Review touched functions for a single responsibility and document missing contracts, especially diagnostics lifecycle decisions.
- [x] 10.4 Correct the stale packaging example. Exclude OpenSpec material in `.vscodeignore`; verify `./node_modules/.bin/vsce ls --readme-path README.extension.md` contains no planning files and retains compiled code, grammar, snippets, icons and language configuration.

## 11. Integrated acceptance

- [x] 11.1 Run `npm test`, the LearningTest comparison and the source-only VS Code host suite in a fresh profile using the README procedure. Record the actual file count, native version, results and any platform gaps. Do not count skipped host or native checks as passes.
- [x] 11.2 Repeat the in-memory format/validate/format comparison on the review subset (files up to 64 KiB), plus the targeted larger cases. Verify stable output, unchanged tokens and comments, and no new built-in errors on previously clean inputs.
- [x] 11.3 Run `openspec validate consolidate-kdic-extension --strict` and match each review and architecture finding to its passing regression or documented cleanup. Verify no unrelated settings, dependencies or reference-version changes.

## Workflow follow-up

- Before syncing, reconcile the separate completed `create-dictionary-from-multiple-files` change with automatic format detection. Do not restore manual header prompts or let overlapping deltas undo publication guarantees.
- After package 11 passes, sync and archive the consolidation through the project workflow. Check the resulting main specs, including the creation entry points and destination rules, then include them and the archived change in the final commit for package 11.

## Verification record

1.1: `ff1a1566750b2e14b22a469ffb8d06b3650b1972`, Node v26.13.0, npm 11.20.0, macOS, Khiops 11.0.3-a.0. All 13 suites passed. LearningTest: 3,376 files, 65 with diagnostics, 0 added, changed or gone. Expectations untouched.

1.2: Validator and provider passed. A nested call open at the cursor sees later variables if closed after the cursor. Without the closing quote and parentheses in the file it swallows the next declaration (reproduced; recovery in 4.1).

1.3: Median ms of five runs after two warmups, single Node process. `Dictionary D\n{\n`, one unindented `Numerical vN;\n` per variable (zero-based), `};\n`. Validation of a pre-indexed document (100 / 24k): 0.342 / 31.143. Registered mock provider at `Numerical result = Sum(|v0, 1);` added last, same sizes then 24k padded with one leading comment to 999,999 / 1,000,001 characters: 0.213 / 31.290 / 38.926 / 0.038. `v0` present only up to the cutoff. Formatting (tab size 4), edited / already formatted:

| Variables | Baseline ms | Package 6 ms |
| --- | ---: | ---: |
| 100 | 0.329 / 0.235 | 0.179 / 0.131 |
| 4k | 15.358 / 6.455 | 4.043 / 3.910 |
| 8k | 158.703 / 14.504 | 9.108 / 7.209 |
| 16k | 588.305 / 28.297 | 19.582 / 15.063 |
| 24k | 1215.726 / 46.321 | 27.705 / 23.452 |

2.3: 13 suites passed, same 65/3,376 with identical diagnostics. Initial validation 0.364 / 34.517 ms; fresh-process comparison against a separate baseline build showed 0.345 / 31.953 vs 0.315–0.338 / 30.691–31.218. Removing repeated line-end lookups yielded 0.373 / 29.874 ms.

3.1: Khiops 11.0.3-a.0 exited **0 in every case**. No output for spaced VarKey, adjacent and split closings, multiline CopyBlock or wrapped second declaration; all five produced built-in errors. The string decoy hid both unknown references from built-in checks. Native primary errors (also followed by parsing cancellation or integrity summaries):

- `Dictionary Phantom used, but not declared`
- `Type of variable b (Categorical) should be (Numerical), like for the first variable in the block`
- `Variable a in the block should not have a derivation rule`
- `Meta-data VarKey (0) should be greater or equal than 1 for variable a in the block`
- `First variable in the block should be of type Categorical, Numerical or Table`
- `syntax error` on line 5 (unnamed), line 3 (stray text); `Missing ';'` on line 6 (missing terminator before brace or next declaration); both errors on line 5 (extra word in tail).

3.5: The CLI fixture exposed a duplicate grammar warning for `Categorical 1bad;`. Retaining the rejected statement start fixed it without changing the fixture. All 13 suites passed, including providers. Exact corpus comparison unchanged (65/3,376).

4.3: Removed only the three approved undeclared-operand warnings produced by scanning `=` inside rejected `TargetVariable` and `Continuous` statements. Direct native checks exited 0 but rejected WrongDicLarge (line 36, missing `;` and syntax error) and ComplexDataErrors (line 1, syntax error outside a dictionary). No errors or verdicts changed. Validator, operand and updated exact comparison passed (65/3,376).

4.4: Simulated uses across Sum / CopyBlock / Sum plus one excess message gave zero-based lines 2,4,2,2 before and 2,3,4,2 after. Real Khiops exited 0 and reported `Variable ghost not found`, `Sparse variable block ghost not found`, `Variable ghost not found` in that order, each in dictionary D, plus integrity errors. Both forms tested. 100 repeated messages over 100 Sum declarations: 24.950 to 0.514 ms (same warmup and median protocol).

5: Registered BuildEntity initially returned 314 rules instead of three target variables. All suites pass after migration. Same four completion inputs as 1.3: 0.207 / 14.721 / 14.088 / 0.039 ms. The host check was added for the integrated run.

6: Nested `2` initially moved from column 47 to 37 on a second pass, now 37 on the first pass. All suites passed. Same machine and inputs: 24k edited 43.9x faster; 8k to 16k ratio 2.15 vs 3.71. Validation 0.203 / 15.016 ms; completion 0.116 / 14.024 / 14.628 / 0.039 ms.

7: Both command paths previously overwrote and opened the competing file. Both now preserve the bytes and report the conflict. Real concurrent publication on macOS produced one complete winner and one EEXIST. Both dictionary suites passed. Windows and filesystems without hard links were not exercised.

8: A missing executable formerly returned `accepts` in the corpus updater. Runner, native parser, corpus and version tests passed, including actual ENOENT and simulated setup failure. Source-only VS Code host passed with debug off, including preserved diagnostics, a successful save before warning dismissal, and stale failures after edits, disablement and path changes.

9: Both duplicate and inconclusive batches previously created and replaced files. Both dictionary suites now pass. Khiops 11.0.3-a.0: `Sales.csv` + `Sales.tsv` rejected (Dictionary Sales already exists); `Sales.csv` + `Margin.tsv` published in order and reloaded with empty output. The initial host assertion saw the previous Show Output panel. Closing it and waiting for activation verified the same outcomes and editor opening with save validation off in a fresh host.

10: Removed compiled output before the move check. All 13 suites and the exact 3,376-file comparison passed after the move and after cleanup. Shared lexical rules remain in the lexer; syntax owns declarations and calls, semantics owns scope resolution. Removed write-only metadata fields, the empty hook and duplicate built-in maps (masking removed in 5). Verified real host activation and observed the subscribed channel's disposal at shutdown with a temporary probe. All five compiler checks passed without suppressions. `vsce ls`: 81 files, all 36 compiled modules, grammar, snippets, images and language configuration, no planning files. Latest vsce 4.1.1 still requires minimatch ^10.2.6; override unchanged.

11.1: All 13 suites passed; exact LearningTest match (65/3,376). macOS source-only VS Code, fresh profile, 3,375 opened in 541s, 64 with diagnostics, no mismatches. VS Code refused `TestKhiops/Bugs/BuildDicoReadFailure/dictionary.kdic` as binary; it is not counted as a host pass. Real Khiops 11.0.3-a.0 passed creation, collision, reload, three native error locations and subsequent clearing; mock outcomes, version gates and mapped output completion passed. No Windows, Linux or unsupported hard-link filesystem run.

11.2: 3,172 files up to 64 KiB: 3,139 changed, 25 unchanged, 8 refused. All 3,164 returned texts were stable on a second pass and token/comment identical, with no new errors on 3,103 previously clean texts. The same checks passed on eight generated cases (4k, 8k, 16k, 24k, each edited and already formatted).

11.3: Strict validation passed. Against `ff1a156`, no change to the manifest (including settings), lockfile or reference version. Review findings and checks:

| Finding | Regression or removal |
| --- | --- |
| Duplicate analysis, cursor-dependent structure, masked lines | 2–3: one scan and syntax publication boundary; validator and context suites cover offsets, quoting, comments and recovery |
| Phantom names, block layout and trailing content | 3: validator and provider tests, native valid/invalid pairs and exact corpus comparison |
| Call boundaries, scope ambiguity and repeated missing names | 4: validator, operand and native parser suites; shared ranges, on-demand calls and indexed references |
| Missing outputs, invalid insertions and incompatible suggestions | 5: provider and operand suites, host mapped targets, controls around the size cutoff |
| Second-pass drift and repeated string reconstruction | 6 and 11.2: formatter and provider tests, corpus invariants and warmed timings |
| Unapproved overwrite and unchecked combined files | 7 and 9: both creation suites, concurrent writers, real host duplicate and clean reload |
| Failed runs mistaken for acceptance | 8: runner, corpus and native parser suites; host failure, recovery and stale-run gates |
| Coupled modules, unused state, compiler gaps and shipped plans | 10: clean build, lifecycle probe, shared maps with custom test maps preserved, strict compiler and package listing |
