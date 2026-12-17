# Spec Delta

## ADDED Requirements

### Requirement: Declaration boundaries independent of layout
The validator SHALL distinguish a valid declaration or block tail from stray text regardless of the reviewed whitespace and line breaks.

#### Scenario: Whitespace in block metadata
- **WHEN** a numerical block member is written as `Numerical a; <VarKey = 1>` instead of `Numerical a; <VarKey=1>`
- **THEN** both forms pass the same member and key checks without a type error

#### Scenario: Block closing across lines
- **WHEN** a named block ends with a valid `CopyBlock` derivation whose argument is on the next line, or its closing brace is adjacent to its name or on the preceding line
- **THEN** the validator reports neither a missing block name or semicolon nor an unknown continuation line

#### Scenario: Next declaration continues below
- **WHEN** a declaration starts after another declaration's semicolon on the same line and its derivation wraps to the next line
- **THEN** the validator does not report the start of that declaration as illegal trailing content

#### Scenario: Invalid block or trailing text
- **WHEN** a block has mixed types, an individually derived member, a missing name or terminator, or a declaration is followed by actual stray text
- **THEN** the validator still reports the applicable error on the offending text

### Requirement: Actual dictionary headers
Only declarations in the document SHALL satisfy references to a dictionary.

#### Scenario: Dictionary-like text
- **WHEN** the only occurrence of `Dictionary Phantom` is in a string, metadata value, quoted variable name or comment
- **THEN** both `Table(Phantom)` and `Entity(Phantom)` are reported as unknown relations

#### Scenario: Real declaration later in the file
- **WHEN** a referenced dictionary is declared later, including with a backquoted name
- **THEN** the reference is recognized by its decoded name

## MODIFIED Requirements

### Requirement: Standalone smoke test
The smoke-test CLI SHALL validate `.kdic` files recursively using the compiled validator and rule definitions.

#### Scenario: Errors only
- **WHEN** the CLI runs with `--errors-only`
- **THEN** it omits warnings from the report and exits with status 1 if reported errors exist, otherwise 0

#### Scenario: Missing compiled validator or target
- **WHEN** the compiled validator or target directory does not exist
- **THEN** the CLI reports the problem and exits with status 2

#### Scenario: Comparison with the known diagnostics of a corpus
- **WHEN** the CLI runs with `--expected <file>`, a JSON file listing, by path relative to the directory, the exact diagnostics of each file that has some
- **THEN** it reports the files whose diagnostics differ (new, changed, no longer having any), ignores the entries of files that are not in the directory, and exits with status 1 if anything differs, otherwise 0
- **AND** `--errors-only` cannot be combined with it, nor can `--update-expected`; a missing file or option value exits with status 2

#### Scenario: Updating the known diagnostics
- **WHEN** the CLI runs with `--update-expected <file>`
- **THEN** it rewrites the file from the current diagnostics, keeping the Khiops verdict and the note of the files already listed and the entries of files that are not in the directory
- **AND** for each new entry it records `rejects` for a completed parser rejection even at exit zero, `accepts` only for successful completion without errors, and `unknown` for an inconclusive check
- **AND** it lists the files with an error although Khiops accepts them

#### Scenario: Inconclusive verdict
- **WHEN** the executable is missing, a scenario cannot be prepared, the process cannot start, is interrupted, times out or exits unsuccessfully without a dictionary error
- **THEN** the new entry receives `unknown` regardless of elapsed time or empty output
