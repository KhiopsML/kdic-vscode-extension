# Proposal

## Why

Dictionary creation currently asks users to decide whether each source has a header and what field separator it uses. Khiops already provides **Detect File Format**, which can infer both settings and remove these repetitive choices.

## What Changes

- Run Khiops file-format detection for each source before building its dictionary.
- Remove the header and field-separator prompts from single-file and multi-file creation.
- If detection fails, report the failure without asking for manual settings. In multi-file creation, continue with the other sources and include only successful results.
- Preserve existing destination, overwrite-confirmation, and no-partial-result behavior.

## Capabilities

### New Capabilities

### Modified Capabilities

- `khiops-dictionary-creation`: replace per-source header and separator choices with automatic detection, including failure behavior.

## Impact

- `src/dictionary-creation.ts` and `src/dictionary-builder.ts`: remove manual format choices and invoke Khiops detection for each source.
- Dictionary creation tests and the `khiops-dictionary-creation` spec.
- `README.md` and `README.extension.md`: describe automatic format detection.
