# Proposal

## Why

Dictionary creation currently asks whether the first line contains a header, but assumes tab-separated data. Files using another field separator can therefore produce an incorrect dictionary. Let users specify the separator while making the common tab-separated case require no extra typing.

## What Changes

- Ask for the field separator during dictionary creation; an empty answer (pressing Return) selects the default tabulation.
- Allow the space marker `S`, semicolon, comma, or another single character.
- Apply the selected separator independently to each source in both single-file and multi-file creation.

## Capabilities

### New Capabilities

### Modified Capabilities

- `khiops-dictionary-creation`: add a per-source field-separator choice, with tabulation as the default.

## Impact

- `src/dictionary-creation.ts`: collect the separator choice for each source.
- `src/dictionary-builder.ts`: pass the selected separator to Khiops when building the scenario.
- Dictionary-creation tests and user documentation.
