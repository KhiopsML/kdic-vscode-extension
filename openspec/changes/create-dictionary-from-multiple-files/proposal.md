# Proposal

## Why

Users can currently build a dictionary from only one data file per command. When a dataset is split across several files, they must repeat the workflow and combine the generated dictionaries themselves. Supporting a multi-file selection will create one convenient `.kdic` file while keeping an individual failure from blocking the other sources.

## What Changes

- Allow the Explorer creation command to accept multiple selected local data files.
- Ask whether each selected file has a header, and build each source independently.
- Combine successful dictionary outputs into `dictionary.kdic` in the folder of the first selected file.
- Report failed sources while continuing with the others; do not create or replace `dictionary.kdic` if every source fails.
- Preserve the existing single-file workflow and its destination naming.

## Capabilities

### New Capabilities

### Modified Capabilities

- `khiops-dictionary-creation`: add multi-file selection, per-source header choices, a shared output destination, and isolated failure handling.

## Impact

- `package.json`: expose the Explorer command for a multi-file selection.
- `src/dictionary-creation.ts` and `src/dictionary-builder.ts`: coordinate per-source choices, creation, output assembly, and reporting.
- Dictionary command and builder tests; the existing dictionary-creation specification.
- `README.md` and `README.extension.md`: document the multi-file workflow.
