# Proposal

## Why

The KDIC formatter currently normalizes indentation and spacing but leaves declaration types unaligned, preserves comment spacing as-is, and never wraps long derivations. These additions should improve readability without reflowing generated `Structure` variables or changing KDIC tokens.

## What Changes

- Align declaration types within dictionaries and variable blocks, accounting for the optional `Unused` prefix.
- Add one blank line before a leading group of comments inside a dictionary or variable block, without splitting the group or separating it from the declaration it documents.
- Add a configurable maximum line length, defaulting to 120 columns, and wrap only derivations of variables not declared as `Structure(...)`.
- Align continuation operands under the first operand. Preserve existing derivation line breaks and do not split an indivisible operand.
- Always emit spaces for indentation, using the editor's `tabSize` to determine indentation width and ignoring `insertSpaces`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `kdic-editor-support`: extend KDIC formatting behavior with declaration alignment, comment-group spacing, controlled derivation wrapping, and spaces-only indentation.

## Impact

- Update the plain TypeScript formatter and its focused tests.
- Pass the line-length setting through the VS Code formatting provider and contribute it to the extension settings.
- Update formatter documentation and the `kdic-editor-support` specification.
- No Khiops executable or new dependency is required.
