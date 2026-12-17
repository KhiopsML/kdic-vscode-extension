# Spec Delta

## ADDED Requirements

### Requirement: Format KDIC documents
The extension SHALL format a `.kdic` document through VS Code's Format Document action, using the editor's indentation settings and without requiring Khiops or another formatter.

#### Scenario: Format a dictionary
- **WHEN** the user requests Format Document for a `.kdic` file
- **THEN** dictionary bodies are indented one editor indentation level, variable-block members one additional level, and closing braces align with their containing block
- **AND** horizontal spacing is normalized around declarations, assignments, commas, and metadata without reordering declarations

#### Scenario: Format an already formatted document
- **WHEN** the user requests Format Document on a document that already follows the formatter's layout
- **THEN** the document text remains unchanged

### Requirement: Preserve KDIC text and comments
Formatting SHALL preserve the order and spelling of all non-whitespace KDIC tokens and comments, and SHALL NOT move comments to another line or change which declaration they accompany.

#### Scenario: Preserve labels and comments
- **WHEN** a dictionary contains leading comments, a variable has a trailing label, or a block contains internal comments
- **THEN** formatting preserves the comment text, line, order, and association while allowing its indentation to change

#### Scenario: Preserve derivation layout
- **WHEN** a derivation spans multiple lines or contains nested rule calls
- **THEN** formatting preserves its existing line breaks and does not wrap, unwrap, or realign the expression

### Requirement: Format incomplete documents safely
Formatting SHALL NOT require the document to pass built-in or native validation, and SHALL avoid changing text when dictionary or variable-block boundaries cannot be determined reliably.

#### Scenario: Incomplete declaration
- **WHEN** a document contains an incomplete declaration or derivation but its dictionary and variable-block boundaries are balanced
- **THEN** the formatter still formats the unambiguous document structure

#### Scenario: Ambiguous block structure
- **WHEN** unmatched braces make dictionary or variable-block nesting ambiguous
- **THEN** the formatter returns no edits for the document

#### Scenario: Isolated carriage return
- **WHEN** the underlying `.kdic` file contains an isolated carriage return that VS Code represents as a line break
- **THEN** the formatter returns no edits for the document
