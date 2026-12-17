# Design

## Context

See [proposal.md](proposal.md) for motivation. At `ff1a156` the 13 local suites passed and the built-in diagnostics matched the reference on 3,376 files. Yet the structure scanner recognized a member with `<VarKey = 1>` that the line checker rejected, and the scope resolver found output variables that the provider never offered. The review used Khiops 11.0.3-a.0, a simulated provider and temporary files; it did not run the VS Code host suite.

The median corpus file has 1,819 characters, but 54 files over one million characters account for 87% of the text. The largest has 46 million characters. Most inputs are complete; they cannot substitute for tests at an editing cursor.

## Goals / Non-Goals

**Goals:** Make one component responsible for each language fact. Keep the parser usable on incomplete input, independent of VS Code, diagnostic policy and layout. Migrate one consumer at a time and remove its superseded logic in the same step.

**Non-Goals:** No parser rewrite, exhaustive syntax tree, persistent document cache, new user setting, dependency upgrade, release or automatic regeneration of corpus expectations.

## Decisions

### 1. Share syntax facts, not a mandatory pipeline

Use the existing plain TypeScript modules. Each consumer stops at the level it needs:

```text
source and positions -> lexer -> document structure + calls on demand
                                      |                  |
                                      |                  +--> names, types and scopes
                                      v                               |
                                whitespace layout                     v
                                                   validation, completion, error location
```

Make `scanDocument` the common entry point for a given text revision, including for `validate`. Reuse the supplied editor document or the plain text document, not a second copy with a second line index. Keep the original text, positioned tokens including comments, significant-token indices, metadata, declarations and syntax issues available together. Do not mix token indices from different views or reuse offsets after changing the text.

The lexer owns quotes, escapes and comments. The scanner records facts such as a missing terminator, not whether the user should see an error while typing. Apply cursor-line suppression in validation, not during parsing. This removes the need for a throwaway diagnostic collector in other consumers. Sharing the analysis code does not require retaining documents between editor requests.

### 2. Recognize declarations and blocks once

Use `StructureScanner`, metadata tags and `dictionariesByName` instead of searching raw text. Preserve source order and duplicates: existence, unique resolution, duplicate reporting and ordered completion are different queries. An unfinished header can provide useful editing context without turning every occurrence of `Dictionary` into a declaration.

Retain the boundaries of members, metadata, closing braces, names, derivations and terminators even when a block is unnamed or incomplete. Distinguish another statement after `;` from stray text on the same line. Use those facts for block checks rather than making the line regexes more permissive. Keep genuinely line-oriented warnings until covered elsewhere; delete the line bookkeeping and masked copies that no longer serve a check.

### 3. Read expressions on demand and resolve scopes separately

Expose the derivation ranges of both variables and blocks from the structure, rather than rediscovering assignment signs across the dictionary. Extend `parseCall` to retain operand ranges and separator positions, including for operands it cannot classify. Use the same boundaries for a complete expression and for a prefix ending at the cursor. Do not build every call tree up front or require a recognized rule to read balanced syntax.

Keep the catalogue and `call-scopes` responsible for semantic decisions. Distinguish input, mapped output, exhausted signature and no operand. Determine expected type and resolved dictionary independently: `TableMean(unknown, ` still expects a number, but supplies no variable scope; an `any` input is not an exhausted signature. Interpret `:` as an output mapping only where the rule supports it. Preserve nested scopes, leading dots and the limits on unverified rules.

For native errors, visit variable and block uses in source order with the same scope resolution. Match repeated errors to successive uses by dictionary and name within one native result, not by rescanning from the first declaration for every message. Retain explicit line numbers and the existing fallback for unresolvable messages. The missed block use was reproduced with simulated output; check the real binary separately.

### 4. Separate cursor context from rendering suggestions

Keep partial words, replacement ranges and the large-document line-only fallback local to completion. For ordinary documents use the shared tokens, declarations and open calls instead of gating scope lookup on a separate character-based call scan. Treat an unresolved output as an output, not as a request for the rule catalogue. Use `encodeIdentifier` for relation names. The VS Code provider renders the resulting choices rather than interpreting the grammar.

### 5. Calculate the final layout before emitting whitespace

Use the shared declaration and operand boundaries, not a second parser or a serialization of semantic arguments. The formatter still owns indentation, widths, existing line breaks and whitespace edits. It must not require successful validation or a known signature. Preserve comments and leave unsafe regions alone.

Carry the final column of a moved call into its nested continuations rather than aligning them against the original line or retrying the entire document indefinitely. Apply ordered, non-overlapping edits by joining untouched slices and replacements once per phase. Keep the final token/comment equivalence check. A faster implementation that needs a second Format Document invocation is not acceptable.

### 6. Carry permission to replace all the way to publication

`confirmDestination` currently returns the same value for a free path and an approved replacement. Distinguish cancellation, exclusive creation and approved replacement. Keep staging beside the destination and use a no-replace operation for exclusive creation, for example linking the complete staged file to the free name, then cleaning up the staging directory. Keep the existing replacement path for explicit approval. A second existence check followed by unconditional rename still races; writing directly to the public path can expose a partial file.

### 7. Share a trustworthy outcome, not just output text

Keep process status and output from `execKhiops` through `runKhiops`. Classify once for the editor, batch check, smoke test and host fixture selector. Setup failures, interruption and incomplete output are inconclusive. Otherwise check recognized parser errors even at exit zero, then treat an unexplained failing exit as inconclusive. Only the remaining successful runs are clean. Elapsed time is not a substitute for process status.

Keep the existing save queue, version probe and currency checks. Check currency before showing an execution warning as well as before publishing diagnostics. Do not convert a process failure into a document error or a clean result. Preserve the last published diagnostics on failure until a current result or an existing clearing event supersedes them.

### 8. Generate privately, assemble if needed, publish once

Share selection checks, destination decision, progress, version check, reporting and opening. Keep separate rules for naming, exact single-source bytes and ordered batch assembly. Generate each source in isolation without calling the public single-file publication path for intermediates. If some sources fail, retain independent successes. Require a clean check of the assembled temporary file with the same Khiops binary before publishing under the original destination decision.

Checking file stems would miss names transformed by Khiops. Checking only with the built-in validator would not cover native rejection. One extra check per batch is preferable to opening a broken file. Do not rename, re-encode or silently drop conflicting definitions.

### 9. Organize modules by responsibility after migration

Group shared syntax and scope resolution separately from validation once the boundaries are stable. Keep moves mechanical and separate from behavior changes. Remove confirmed write-only metadata and obsolete masking logic; reuse the shared rule maps where callers use the built-in catalogue. Keep test-specific rule maps. Prefer short functions and comments on invariants over new wrappers or boilerplate. Enable compiler checks already passing at baseline. Exclude planning material from packaging without dropping runtime assets or changing the debugging policy for source maps.

## Risks / Trade-offs

- **Incomplete syntax:** a missing delimiter can swallow the next declaration. Test recovery at unambiguous boundaries, including a following declaration and dictionary; leave uncertain scopes unresolved instead of guessing from a newline.
- **Lost diagnostics:** exercise unnamed blocks, malformed tails, mixed members, stray text and unknown lines before retiring line checks. Compare exact diagnostic locations as well as counts.
- **Large files:** measure both ordinary and generated inputs. Keep the 1,000,000-character completion cutoff before whole-document work; do not optimize for the median alone.
- **Filesystem support:** a no-replace primitive may be unavailable. Report the failure without falling back to an overwrite; test the actual filesystem operation and record platform gaps.
- **Tests simulating only successful creation:** current mocks emit the same dictionary name for unrelated inputs and assume every scenario creates a file. Distinguish generation from validation and use distinct names except in the collision test.
- **Inaccurate corpus baseline:** `--update-expected` retains old verdicts. Recheck disputed files directly with Khiops; never approve a new error from a cached or inconclusive verdict.
- **Misleading timing:** compare warmed median times on the same machine and synthetic inputs. Keep wall-clock checks out of unit tests.
- **Overlapping specifications:** the older multi-file delta modifies creation and still includes obsolete manual prompts. Reconcile that change separately before syncing this one. Preserve automatic detection and check the resulting creation contract, not just its syntax.

## Migration Plan

Follow the package numbers in [tasks.md](tasks.md):

1. Establish characterization tests and measurements (1), then unify document analysis without behavior changes (2).
2. Migrate declaration and block validation (3), then expressions, scopes and native error locations (4). Completion (5) and formatting (6) both use those results; neither depends on the other.
3. Publication safety (7) and native execution outcomes (8) are independent of each other and of the parser. They can ship earlier, especially the overwrite fix. Combined creation (9) needs both.
4. Finish the maintenance review (10) and integrated checks (11). Hold a failing package and its dependents rather than weakening the baseline. No user data or settings migration is needed.
