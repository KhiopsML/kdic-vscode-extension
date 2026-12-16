# Design

## Context

See `proposal.md` for motivation and `specs/kdic-editor-support/spec.md` for the behavior contract. The current formatter is plain TypeScript: it tokenizes KDIC, formats line indentation and spacing, and confirms that token kinds, spelling, and order are unchanged. The VS Code provider passes editor formatting options from `language-features.ts`.

## Goals / Non-Goals

**Goals:**

- Keep formatting independent of VS Code and Khiops in the formatter module.
- Preserve existing line breaks and all non-whitespace tokens while allowing new blank lines and derivation breaks.
- Make indentation portable by always writing spaces, with `tabSize` controlling indentation width.
- Keep formatting idempotent and safe for incomplete documents.

**Non-Goals:**

- Wrap declarations without derivations or variables declared as `Structure(...)`.
- Split identifiers, strings, or indivisible operands to enforce a hard line-width limit.
- Reorder declarations, change derivation semantics, or introduce a full KDIC parser.

## Decisions

### Keep the formatter independent and configure line width through the provider

Add a maximum-line-length option to the plain formatter input. The VS Code provider reads `kdic.formatting.maxLineLength` from extension configuration, defaulting to 120, and passes it alongside `tabSize`. The formatter ignores `insertSpaces` and emits spaces for every indentation level, using `tabSize` to determine their count. This gives formatted files consistent indentation when opened in editors with different tab-width settings.

### Align types relative to each block's structural indentation

Continue to indent dictionary and variable-block contents from brace depth. Within each scope, place the `Unused` prefix at the normal declaration indentation and align its type with non-`Unused` types by adding seven spaces after the structural indentation on those declarations. Seven is the width of `Unused` plus its following separator; it is not an absolute column and therefore does not depend on `tabSize`.

### Separate full-line comment groups without moving them

Treat consecutive lines whose first token is a `//` comment and have no code before it as one group. Before a group inside a dictionary or variable block, ensure exactly one blank line; retain an existing blank line rather than adding another. Keep the comment group adjacent to the declaration or closing brace it precedes, and leave trailing declaration comments alone. Generate added blank lines using the document's existing line ending.

### Wrap derivations at safe operand boundaries

Use the token stream and statement boundaries to identify a declaration's type and derivation, excluding `Structure(...)` declarations. Add breaks at outer operand boundaries and align continuation operands under the first operand of their call. Align existing continuation operands, including those in nested calls, without removing existing line breaks. Track nested parentheses and brackets so commas inside strings or nested calls are not mistaken for outer separators. If no safe operand boundary can bring a line under the threshold, leave the indivisible operand intact and allow that line to exceed the configured width.

The line width is a wrapping threshold, not a guarantee: a long declaration prefix, comment, indivisible operand, or continuation aligned far to the right may still produce an overlong line. The formatter does not split quoted values or identifiers to force the limit.

### Preserve the formatter's lossless invariant

Continue applying whitespace and newline edits by source offsets and verify the result tokenizes to the same ordered token kinds and text as the input. Compose indentation, comment spacing, and wrapping edits so they do not overlap. Repeated formatting must make no further changes.

## Risks / Trade-offs

- [Ignoring `insertSpaces` changes the existing editor-preference behavior] → Always emit spaces, retain `tabSize`, and document the spaces-only output.
- [A configured maximum can be exceeded] → Treat it as a threshold and explicitly preserve indivisible operands rather than changing KDIC text.
- [Inserted blank lines and wraps shift later line numbers] → Only insert them before comment groups or at operand boundaries; preserve token order, text, and comment association.
- [Incomplete or unusual derivations may not have safe operand boundaries] → Skip wrapping when the token structure is ambiguous while continuing other unambiguous formatting.

## Migration Plan

No file migration is needed. The new setting affects future Format Document and format-on-save operations; users may see one formatting change the next time they format an existing dictionary. Rolling back the extension change removes the setting and restores the previous formatter behavior.
