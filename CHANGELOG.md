# Changelog

Notable changes to the Khiops Dictionary extension are documented here.

## Unreleased

- Format `.kdic` documents in VS Code, preserving comments and derivation line breaks. The formatter aligns variable-block braces and full-line comments with variable types and reserves space for `Unused` at each nesting level.
- Clarify missing-value handling, rule results, and date/time operand constraints in completion and hover using the upcoming Khiops documentation. Some behavior may differ in installed Khiops versions.
- Complete dictionary-key operands with categorical variables, filter derivation operand suggestions by expected type, and stop suggesting operands once a fixed-arity rule is complete.
- Capture Khiops logs through standard output on Windows.
- Find the new macOS `MODL_openmpi` executable and disable MPI initialization for all Khiops runs, preventing macOS crashes and improving performance on Windows and Linux.
- Automatically detect headers and field separators per source when creating dictionaries from one or multiple files, without manual format prompts. Multi-file creation continues after individual failures and leaves the destination unchanged if all sources fail.
- Check the combined dictionary with Khiops before writing it, even when validation on save is disabled. A rejected or incomplete check leaves the destination unchanged.
- Prevent dictionary creation from overwriting a file that appeared after the command started without approval to replace it.
- Keep previous native diagnostics when a Khiops check cannot finish. **Show Output** explains the failure even with debug traces off.
- Warn when the installed Khiops version differs from the documentation reference or cannot be determined, without blocking validation or dictionary creation.
- Share dictionary parsing and operand scope resolution across validation, completion and native error reporting. Recognize multiline headers and declarations, and speed up formatting of large dictionaries.

## 0.3.0 - 2026-11-26

- Add completion and hover documentation for instance-building derivation rules. They belong to the next Khiops release, still in development, and are not known to Khiops 11.0.2.
- Check supported instance-building mappings, operand scopes, and call placement against the target dictionary and verified Khiops behavior. `BuildTemporalJoin` is offered for editing, but its semantic checks are not yet enabled.
- Add a command to create a dictionary from a data file using Khiops.

## 0.2.1

- Add checks for dictionary and variable names, variable-block keys and defaults, multi-table schema keys, and invalid statement starts.
- Update the packaging dependency override for a minimatch security advisory.

## 0.2.0

- Check constants, variables, nested calls, secondary-table operands, and scope operators in derivations.
- Complete variables and variable blocks in the appropriate operand scope, and offer `#Missing` for numerical operands.
- Validate and complete date and time format metadata.
- Improve the positioning of native Khiops diagnostics for table-rule operands.

## 0.1.2

- Harden built-in dictionary validation and Khiops executable discovery.
- Improve capture and positioning of native Khiops diagnostics, including on Windows.

## 0.1.1

- Fix Windows path quoting and settings precedence, and refine extension configuration and Khiops validation.

## 0.1.0

- Introduce the Khiops Dictionary language support for `.kdic` files, including syntax highlighting, snippets, completion, and hover.
- Add built-in diagnostics for dictionary structure, metadata, variable declarations, and derivation-rule types, plus a smoke-test suite.
- Add configurable Khiops validation on save, executable paths, runtime settings, and debug traces.
- Expand the derivation-rule catalogue and reduce false diagnostics in quoted text and comments.
