# Design

## Context

See `proposal.md` for motivation and `specs/khiops-dictionary-creation/spec.md` for the behavior contract. The command currently collects `headerLineUsed` and `fieldSeparator` in `dictionary-creation.ts`; `dictionary-builder.ts` writes both values into the batch scenario before `BuildClassDef`. Multi-file creation already runs the same builder separately for each source and publishes only successful results.

Khiops exposes `DatabaseFormatDetector.DetectFileFormat` as a batch action. It infers the header and separator from the source and updates the database settings before subsequent actions.

## Goals / Non-Goals

**Goals:**
- Use Khiops's detector in the shared creation scenario so single- and multi-file flows behave consistently.
- Keep each multi-file detection isolated to its own source and preserve existing failure and publication guarantees.
- Remove obsolete format-choice inputs from the command, builder options, tests, and user documentation.

**Non-Goals:**
- Implement a second file-format detection algorithm in the extension.
- Add a manual fallback, new setting, or a new dependency.
- Change destination naming, overwrite confirmation, or combined-dictionary assembly.

## Decisions

### Detect inside the shared Khiops scenario

After setting the source `DatabaseName`, add the `SourceDataTable.DatabaseSpec.Data.DatabaseFormatDetector.DetectFileFormat` action before `BuildClassDef`. The detector then updates Khiops's own header and separator settings, avoiding a separate parse or format-transfer step in TypeScript.

*Alternative*: inspect the source in the extension and pass inferred options to Khiops. Rejected because it would duplicate Khiops's heuristics and risk disagreeing with the native detector.

### Use the same detection path for every source

Remove the header and separator prompts and their values from the creation options. Since each batch source already gets its own builder run and scenario, inserting detection into that shared scenario detects every file independently without changing batch orchestration.

*Alternative*: detect once for the whole batch. Rejected because selected files may have different formats.

### Reuse existing Khiops failure handling

Do not add a manual fallback. A detector error makes that source's build fail through the existing Khiops output/error handling; the single-file path leaves the destination unchanged, while multi-file creation reports the failed source and continues with the remaining files.

*Alternative*: prompt for header and separator when detection fails. Rejected because it would retain the interaction this change removes and make single- and multi-file behavior less predictable.

## Risks / Trade-offs

- **Heuristic detection may misclassify ambiguous input** → Verify representative header and separator cases with the native detector; do not publish output for reported detection errors.
- **Detection failure is communicated through Khiops output rather than a structured result** → Test the real detector's failure output and ensure it is classified as a failed source by the existing error parser.

## Migration Plan

No user configuration migration is needed. Remove the obsolete header/separator choices and update the creation tests and README descriptions. Existing destinations and temporary-file handling remain unchanged; reverting the scenario and UI changes restores the current workflow.
