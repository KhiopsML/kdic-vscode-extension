# Proposal

## Why

The extension has no editor-friendly way to format `.kdic` files. Rewriting a dictionary through Khiops is not a suitable everyday formatter, and it would make formatting depend on an external executable.

## What Changes

- Add document formatting for `.kdic` files directly to the VS Code extension.
- Format locally with a small KDIC-specific implementation, without Khiops, Prettier, or clang-format.
- Start with structural indentation and consistent spacing while preserving comments, token text, and existing derivation line breaks.
- Keep formatting available while a document is being edited; do not require a clean validation result.
- Do not add format-on-type, range formatting, column alignment, derivation reflow, or formatter-specific settings in the first version.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `kdic-editor-support`: add a requirement for formatting KDIC documents in VS Code.

## Impact

- Register a VS Code document-formatting provider and keep the formatting algorithm in a plain TypeScript module.
- Add focused formatter tests and document the new capability in the project documentation.
- No dependency or Khiops executable is required.
