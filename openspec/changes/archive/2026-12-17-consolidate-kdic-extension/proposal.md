# Proposal

## Why

Validation, completion, formatting and native error location interpret parts of the same KDIC text differently. Consolidating the existing parser first addresses that shared cause; separate fixes are still needed for an unconfirmed overwrite, an invalid combined dictionary and a failed Khiops launch recorded as acceptance.

## What Changes

- Establish one source of syntax facts for complete and partially typed documents, initially without changing behavior. Share declaration and call boundaries across consumers, and scope resolution where needed, including for repeated native errors in variable and block derivations.
- Use parsed declarations and metadata to avoid blocking valid blocks and wrapped declarations. Use actual headers, not dictionary-like text inside a value, to resolve relations.
- Complete quoted relation names and instance-building outputs through the VS Code provider. Document the compatible-type filtering already implemented and tested.
- Make nested formatting stable after one pass and avoid rebuilding the entire document for each whitespace edit.
- Protect a destination that appears during creation. Build sources in isolation, check the combined result with Khiops and publish once. Keep partial success for independent source failures, but never publish a conflicting assembly.
- Distinguish a clean check, a dictionary rejected by Khiops and an inconclusive run, both in the editor and in corpus verdicts.
- Remove redundant state and duplicate flows, tighten compiler checks, document the decisions that matter, and keep planning archives out of the extension.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `khiops-dictionary-creation`: exclusive creation unless replacement was approved; checked multi-source publication.
- `khiops-native-validation`: visible execution failures distinct from dictionary errors.
- `kdic-built-in-validation`: reliable corpus verdicts, declaration boundaries, block whitespace and relation references.
- `kdic-editor-support`: valid relation insertions, output-name completion, compatible inputs and stable formatting.

## Impact

Start with the shared language analysis, then migrate its consumers in independently testable steps. The Khiops execution and publication fixes do not depend on that migration. The work affects the existing TypeScript modules, smoke-test and host callers, regression tests, documentation and packaging exclusions. Combined creation adds a native check before publication; single-source creation does not. No new dependency, setting, command, language feature, parser framework or change to the reference Khiops version is proposed.

The completed, unarchived `create-dictionary-from-multiple-files` change still describes manual header prompts. Reconcile its overlapping requirements before syncing this change, preserving the current automatic detection. Do not apply the old delta verbatim.
