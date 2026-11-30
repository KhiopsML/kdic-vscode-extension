# Design

## Context

See the proposal for motivation and the editor-support delta for the observable behavior. Rule completion and rule hover share each catalogue entry's `documentation`; `#Missing` uses a separate completion entry and is not currently a hover target. Parsing and validation check syntax and types, not values computed by Khiops.

## Goals / Non-Goals

**Goals:**
- Keep completion and hover consistent while incorporating the branch's specific distinctions.
- Preserve the distinction between the published reference and upcoming behavior.

**Non-Goals:**
- Evaluate derivations, add value-range diagnostics, alter parsing or change completion positions.
- Add a new hover target for `#Missing`, change the runtime version reference, or claim the installed binary implements every documented behavior.

## Decisions

1. **Use the documentation branch as the target specification.** The project owner confirmed this applies even where the installed binary differs. In particular, do not omit the documented missing-index and hash behaviors while waiting for a binary change. Identify their upcoming-version provenance in user documentation rather than silently presenting them as guaranteed by Khiops 11.0.2.
2. **Update the existing catalogue and missing-value entry.** They already feed the relevant provider output, so no new provider or per-rule framework is needed. Apply category-level clarifications to each affected rule as applicable; do not imply that every statistical or logical rule has identical behavior.
3. **Treat invalid results as runtime results, not syntax violations.** Fractional integer-only operands and missing or out-of-range indices may yield invalid or fallback results; their documentation alone does not establish that Khiops rejects the dictionary. A new validator would risk false errors and is outside this change.
4. **Compare the entire branch delta, not just examples.** The corrected `ToText`, `ReinforcementVariableAt`, and `ReinforcementClassChangeTagAt` signatures already match the catalogue; preserve them unless another independently demonstrated discrepancy is found. If implementation finds a behavioral change beyond this scope, pause and update the change before implementing it.

## Risks / Trade-offs

- **Future behavior differs from an installed release** → State the source and version distinction in user-facing documentation; native Khiops remains authoritative for the installed runtime.
- **Overgeneralizing category notes** → Check each affected rule against its own entry and the category introduction, including exceptions such as table counts on empty tables.
- **Unrelated provider behavior regresses** → Exercise representative completion documentation and rule hover output, and run the existing tests without changing provider context logic.
