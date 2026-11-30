# Proposal

## Why

The upcoming Khiops dictionary reference clarifies missing-value behavior and corrects several rule descriptions. The extension's completion documentation and rule hovers currently omit important distinctions, such as a missing condition being true and statistical rules ignoring missing values.

## What Changes

- Update rule completion documentation and hovers to reflect the relevant changes in the `281-clarify-handling-of-missing-values-by-derivation-rules` documentation branch, including missing values, invalid indices, and date/time operand constraints.
- Expand the `#Missing` completion documentation with comparison and recoding guidance.
- Check the corrected rule signatures against the catalogue and preserve existing parsing, validation, and completion behavior unless a demonstrated mismatch requires a separate change.
- Clearly distinguish the target documentation from the published Khiops 11.0.2 reference where behavior may depend on a future Khiops version.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `kdic-editor-support`: Accurate missing-value and rule behavior in completion documentation and rule hovers.

## Impact

- Rule and language completion data in `src/derivation-rules.ts` and `src/language-data.ts`; focused provider tests and user documentation.
- No dependencies or native-runtime changes. The extension does not evaluate derivations or reject valid inputs that merely yield invalid or missing values.
