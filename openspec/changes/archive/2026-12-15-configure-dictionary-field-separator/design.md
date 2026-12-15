# Design

## Context

See `proposal.md` for motivation and `specs/khiops-dictionary-creation/spec.md` for the behavior contract. The command currently asks for the header in a Quick Pick. In multi-file creation, it collects each source's header choice before starting any Khiops run. `buildCreationScenario` writes `HeaderLineUsed` before `BuildClassDef`; tabulation is currently left to Khiops's default.

On the installed Khiops 11.0.3-a.0 binary, a creation scenario using `SourceDataTable.DatabaseSpec.Data.FieldSeparator` produced the expected header fields for space (`S`), semicolon, comma and pipe separators. Omitting the setting used tabulation.

## Goals / Non-Goals

**Goals:**
- Keep the header choice explicit and unchanged.
- Support an arbitrary single-character separator while making Return select the default tabulation.
- Keep each source's header and separator choices together through both creation paths.

**Non-Goals:**
- Add a workspace setting or change Khiops's default.
- Change destination naming, dictionary assembly, or failure handling.

## Decisions

### Use an input box for the separator

Use a VS Code input box after the header choice. Leave its value empty and explain in the prompt that Return keeps tabulation, `S` means space, and one other character selects that separator. This makes the common default a single Return and permits separators that would not fit a finite Quick Pick list. Treat an empty answer as tabulation; treat a dismissed prompt as cancellation. Validate non-empty input as one character without trimming it.

### Collect choices per source before running Khiops

For one file, ask for its header and separator before confirming replacement and starting the run. For a multi-file selection, collect both choices for every source before starting any run, matching the existing header-choice cancellation behavior. Store the separator alongside the header choice in the source options passed to the builder, rather than adding another positional boolean-like argument.

### Keep scenario serialization in the builder

Extend `buildCreationScenario` to accept the per-source options and emit `SourceDataTable.DatabaseSpec.Data.FieldSeparator` before `BuildClassDef` when the selected value is not the default tabulation. Omit the setting for an empty answer so Khiops retains its default. Preserve `S` as the representation of a space; pass other accepted characters according to the scenario syntax. Reject line breaks rather than allowing user input to add scenario commands.

## Risks / Trade-offs

- **A custom character may need special handling in a Khiops scenario line** → Keep serialization in one builder function and test the emitted scenario, including `S`, punctuation, and another character, against the Khiops binary.
- **A blank answer could be mistaken for cancellation** → Distinguish an empty submitted value (tabulation) from a dismissed input box (cancel).

## Migration Plan

No migration is required. Existing calls that do not specify a separator continue to use tabulation.
