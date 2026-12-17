# Design

## Context

See `proposal.md` for the motivation and `specs/kdic-editor-support/spec.md` for the behavior contract. The extension already tokenizes KDIC while preserving offsets and comments; its VS Code language features are registered in `language-features.ts`. Validation is deliberately best-effort, so formatting must not depend on a clean validation result.

## Goals / Non-Goals

**Goals:**

- Keep the formatting algorithm plain TypeScript, independently testable without VS Code.
- Use VS Code's existing document-formatting API and indentation options.
- Preserve the source's tokens, comments, line breaks, and derivation layout.
- Avoid changing validation or depending on the Khiops executable.

**Non-Goals:**

- Build a complete KDIC parser or reuse the validation pipeline as a formatting gate.
- Add Prettier, clang-format, another runtime dependency, or formatter-specific settings.
- Implement range formatting, format-on-type, column alignment, or derivation wrapping.

## Decisions

### Register formatting with the existing language features

Register a `DocumentFormattingEditProvider` from `registerLanguageFeatures` in `language-features.ts`, which already owns the VS Code API integration for KDIC. Keep the formatter itself in one documented, plain TypeScript module and pass it the editor's `tabSize` and `insertSpaces` options.

This avoids introducing another VS Code-dependent module or a second extension activation path. A Prettier plugin would make the formatter available to more tools, but would add a parser/printer integration without reducing the KDIC-specific work; it can be considered later if command-line or cross-editor formatting becomes a requirement.

### Format with tokens and structural brace depth

Use `tokenizeKdic` so strings, backtick names, and comments are not mistaken for syntax. A small formatter-local pass tracks dictionary and variable-block brace depth, applies indentation, and normalizes horizontal spacing. It does not parse derivation-rule signatures or consult the rule catalogue: unknown and nested calls need only have their token spacing normalized.

Keep all existing line breaks and blank lines. Normalize spaces between declaration parts, around `=`, after commas, and around metadata; do not reorder declarations, align columns, or wrap expressions. Indent dictionary bodies one editor level and variable-block members one additional level; align each closing brace with its containing block. Shift continuation lines with their declaration while preserving their relative indentation.

If braces are unmatched, the formatter cannot reliably infer block depth and returns no edits. Other validation errors do not block formatting when brace structure remains clear.

### Keep comments and tokens lossless

Format the existing text rather than serializing parsed declarations. Preserve every token's spelling and order, the text and line of every comment, and all line-break positions. The formatter's core test invariant is that tokenizing the result yields the same ordered token kinds and text as tokenizing the input.

The VS Code adapter can return one whole-document edit when the formatted text differs. This keeps the pure formatter's result easy to reason about and makes an already formatted document a no-op.

### Protect files whose editor text differs from disk

Before formatting a file-backed document, use the existing isolated-carriage-return check. If such a character is present, return no edits: VS Code has already represented it as a line break, so formatting the editor text could alter quoted content in the actual file. Untitled documents do not need this file check.

### Keep tests focused

Add a formatter test script for indentation, spacing, comments, quoted delimiters, multiline derivations, malformed brace structure, idempotence, token preservation, and line endings. Add a mocked VS Code provider test for registration, editor options, and the no-edit cases, then include it in `npm test`. No Khiops corpus rerun is needed because validation behavior does not change.

Update the user-facing feature lists and the module tables in `README.md` and `.github/copilot-instructions.md`; document that formatting is available from VS Code without Khiops.

## Risks / Trade-offs

- [A token-based formatter may encounter syntax it does not understand] → Change only whitespace, preserve token order, and return no edits when brace structure is ambiguous.
- [A whole-document edit could normalize content unexpectedly] → Preserve line breaks, comments, and all non-whitespace tokens; test CRLF input and refuse files with isolated carriage returns.
- [Formatting incomplete text can still produce surprising indentation] → Do not require validation success, but do not edit when unmatched braces make the structural depth uncertain.

## Migration Plan

No migration or new setting is needed. Users can invoke VS Code's Format Document action or use the existing `editor.formatOnSave` setting. Removing the provider disables the feature without affecting existing editor support.
