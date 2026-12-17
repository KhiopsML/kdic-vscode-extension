# Khiops Dictionary for VS Code

Language support for Khiops dictionary files (`.kdic`). Edit dictionary files with syntax highlighting, completions, hover documentation, snippets, and diagnostics directly in VS Code.

The extension checks dictionary structure as you type. With Khiops installed, you can also validate dictionaries with the native parser and create them from data files.

## Features

- Syntax highlighting for dictionary declarations, types, derivations, metadata, comments, strings, and numbers
- Format `.kdic` documents with VS Code's **Format Document** action or on save via `editor.formatOnSave`. Formatting aligns variable-block braces and full-line comments with surrounding types, separates comment groups, preserves comments and existing derivation line breaks, and indents with spaces. Long non-`Structure` derivations wrap between operands when possible. Long operands, comments or indentation can exceed the [target width](#settings).
- Completions for keywords, types, dictionary names, dictionary key fields (non-derived categorical variables), derivation rules, compatible operand variables and blocks (in the right dictionary, with `.` for the scope above), `#Missing` for numerical operands, and date and time format metadata keys
- Hover documentation for keywords, types, and derivation rules
- Snippets for common dictionary declarations and table relationships
- Built-in diagnostics for common structural and type errors
- Optional native Khiops diagnostics on save or auto-save
- Create Khiops dictionaries from one or more data files, with automatic header and separator detection
- Support for single-table and multi-table dictionary files

## Quick Start

1. Install **Khiops Dictionary (.kdic)** from the VS Code Marketplace.
2. Open a `.kdic` file.
3. Start editing. Syntax highlighting, completions, hover documentation, and built-in diagnostics are available immediately.
4. For native validation or dictionary creation, install Khiops. Set `kdic.khiopsPath` only if the extension cannot find it automatically.

The extension does not require a Khiops installation for syntax support or built-in validation. If no Khiops binary is found, the extension continues to provide its built-in diagnostics.

## Create a Dictionary from Data Files

With Khiops installed, choose **Create Khiops Dictionary from Data** from the Explorer file context menu, an editor tab's context menu, or the Command Palette. The palette uses the active file, or prompts for one file when no editor is active. Before building a dictionary, Khiops's **Detect File Format** feature detects whether the first line contains column names and identifies the field separator for each source; no manual format choices are needed.

Sources must be local files on the extension host, not `.kdic` files. For one file, the dictionary is created beside it, replacing its final extension. For several files selected in the Explorer, successfully generated dictionaries are combined into `dictionary.kdic` in the folder of the first selected file. You are asked before an existing destination is replaced. If format detection fails, that source is reported as failed without a manual fallback, and its full Khiops output is available in the **Khiops** output channel; other sources continue to be processed. If every source fails, no output is written and an existing destination is preserved. Paths containing line breaks cannot be used. The command uses `kdic.khiopsPath`, or the automatic locations below when it is empty; it is available even when native validation is disabled.

Khiops checks the combined file before publishing it, even when save-time validation is off.
Individual sources can fail independently, but if the combined file is rejected (for example, both
`Sales.csv` and `Sales.tsv` define `Sales`) or the check cannot finish, nothing is created, replaced
or opened. See **Khiops** output for details.

If the destination appears while creation is running, the command reports a conflict and leaves the
other file untouched and unopened. Creating a new destination requires a file system that supports
hard links. If it does not, the command stops rather than risk overwriting another file.

## Native Khiops Validation

Native validation is enabled by default. Configure the executable path in VS Code settings when it is not discovered automatically:

```json
{
  "kdic.khiopsPath": "/Applications/Khiops.app/Contents/Resources/bin/MODL_openmpi"
}
```

The setting accepts either the executable path or its containing directory. The executable names are:

| Platform | Executable     |
| -------- | -------------- |
| macOS    | `MODL_openmpi` |
| Linux    | `MODL_openmpi` |
| Windows  | `MODL.exe`     |

When `kdic.khiopsPath` is empty, the extension looks in the default location for your platform:

- macOS: `/Applications/Khiops.app/Contents/Resources/bin/MODL_openmpi`
- Linux: `/usr/bin/MODL_openmpi`
- Windows: `%KHIOPS_HOME%\bin\MODL.exe`

Built-in diagnostics are produced while editing and Khiops runs on an eligible save only when the built-in validator reports no errors. Built-in warnings do not prevent the native run.

If a check cannot complete, the extension warns without clearing earlier native diagnostics.
Use **Show Output** for details even with debugging off. The next eligible save tries again.

Every Khiops invocation sets `_KHIOPS_SERIAL_NO_MPI=true` to avoid initializing MPI.

### Runtime Version Check

Before native validation or dictionary creation first uses an executable, the extension runs it with `-v` and compares its full version with the documentation reference listed under [Requirements](#requirements). Any difference, including a newer release or a prerelease/build suffix, triggers a non-blocking warning, not a declaration of incompatibility. **Show Output** reveals both versions and the executable path in the **Khiops** output channel. Built-in checks remain unchanged.

Both features share one check per executable path per extension activation, with a five-second timeout. Detection failures also warn and provide output details, but the operation still proceeds. No new setting is needed. Restart the extension to check again after replacing an executable in place.

## Settings

| Setting                         | Default | Purpose                                           |
| ------------------------------- | ------- | ------------------------------------------------- |
| `kdic.formatting.maxLineLength` | `120`   | Target line width in columns (integer, minimum 1) |
| `kdic.enableKhiopsValidation`   | `true`  | Run native Khiops validation on save              |
| `kdic.runKhiopsOnAutoSave`      | `true`  | Run native validation after auto-save events      |
| `kdic.enableDebugTraces`        | `false` | Write detailed Khiops traces to the Output panel  |
| `kdic.khiopsPath`               | empty   | Set the Khiops executable or containing directory |

For large dictionary files, set `kdic.runKhiopsOnAutoSave` to `false` and use save-triggered validation instead.

## Built-in Diagnostics

The built-in validator checks common problems while you edit, including:

- Missing or misplaced semicolons
- Unclosed, unmatched, or incorrectly nested braces, parentheses, and external-key brackets
- Malformed metadata, variable names, or derivation constants
- Invalid dictionary headers and variable blocks
- Key fields that are not `Categorical`
- Key fields missing from the dictionary
- Unknown `Table(...)` and `Entity(...)` dictionary references
- Derivation return-type and argument-type mismatches, for variables, constants and nested calls
- Undeclared derivation arguments
- Invalid derived key fields
- Dictionary and variable names longer than 128 characters
- Date and time format metadata (`DateFormat`, `TimeFormat`, `TimestampFormat`, `TimestampTZFormat`) on a variable of another type, without a string value, or with a format Khiops does not know

Built-in validation is intentionally structural and best-effort. Arguments are checked in the dictionary they are resolved in, including the dictionary of the table for the secondary operands of table and entity rules; operands whose scope is not known are not type-checked. The scope operator `.` is followed up the enclosing scopes. The native Khiops parser remains authoritative for joins and complex block contents.

VS Code turns every carriage return of a file into a line break in the editor, whereas Khiops only treats `\n` as one: an isolated `\r` inside quoted text is legal in a `.kdic` file. For such a file the editor text no longer matches the file, so the built-in diagnostics are turned off for it and the native Khiops check is the one to rely on. Saving rewrites the file with ordinary line breaks, and built-in diagnostics resume.

## Example in VS Code

![Khiops Dictionary extension in VS Code](images/capture_adult.png)

Use **Trigger Suggest** (`Ctrl+Space`, including on macOS) to request completions. Hover over a keyword, type, or derivation rule to see its documentation.

Completion omits variables, blocks and nested rules with known incompatible types. An `any` input
does not filter by type. After `:` or an output comma in an instance-building call, only variables
of the target dictionary or mapped relation are offered. Ambiguous targets give no suggestions.
Dictionary names in `Table(` and `Entity(` are quoted and escaped as needed.

In files over 1,000,000 characters, completions use only the current line. Names of dictionaries,
variables and blocks declared elsewhere in the file are not suggested.

## Troubleshooting

### Native diagnostics do not appear

- Confirm that `kdic.enableKhiopsValidation` is enabled.
- Set `kdic.khiopsPath` to the executable itself when automatic discovery does not find it.
- If a check cannot finish, select **Show Output** in the warning. For more detail, enable `kdic.enableDebugTraces` and check the **Khiops** output channel.

## Requirements

- VS Code 1.79 or later
- Khiops is required for native validation and dictionary creation. Editing, formatting and built-in diagnostics work without it.
- The built-in checks follow the documentation of **Khiops 11.0.2** published on khiops.org, plus the instance-building rules (`BuildEntity`, `BuildTableView`, …) of the next Khiops release, which Khiops 11.0.2 does not know. Native validation uses the Khiops you installed, whatever its version.
- Completion and hover also include upcoming documentation clarifying missing-value and rule behavior. Some of these behaviors may differ in the installed Khiops version.

## Links

- [Khiops dictionary file documentation](https://khiops.org/api-docs/kdic/dictionary-files/)
- [Kdic VS Code extension repository](https://github.com/KhiopsML/kdic-vscode-extension)
- [Report an issue](https://github.com/KhiopsML/kdic-vscode-extension/issues)
