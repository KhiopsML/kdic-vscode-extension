# Spec Delta

## MODIFIED Requirements

### Requirement: Format KDIC documents
The extension SHALL format a `.kdic` document through VS Code's Format Document action, using `tabSize` for indentation width and spaces for indentation regardless of `insertSpaces`, without requiring Khiops or another formatter.

#### Scenario: Format a dictionary
- **WHEN** the user requests Format Document for a `.kdic` file
- **THEN** dictionary bodies are indented one editor indentation level, variable-block members one additional level, and closing braces align with their containing block
- **AND** variable types are aligned within each dictionary or variable block, whether or not a declaration has the `Unused` prefix
- **AND** horizontal spacing is normalized around declarations, assignments, commas, and metadata without reordering declarations

#### Scenario: Format an already formatted document
- **WHEN** the user requests Format Document on a document that already follows the formatter's layout
- **THEN** the document text remains unchanged

#### Scenario: Use spaces with either editor indentation style
- **WHEN** the user's editor settings specify tabs or spaces and a tab size
- **THEN** the formatter emits spaces for indentation and uses the configured tab size to determine indentation width

#### Scenario: Wrap an overlong derivation
- **WHEN** a derivation of a variable not declared as `Structure(...)` exceeds the configured maximum line length and has safe operand boundaries
- **THEN** formatting adds line breaks at operand separators as needed to meet the configured threshold without changing token order or spelling
- **AND** continuation operands align under the first operand of their call
- **AND** formatting does not insert a line break after `=`

#### Scenario: Leave technical structures unwrapped
- **WHEN** a derivation belongs to a variable declared as `Structure(...)`
- **THEN** formatting does not wrap it, even when it exceeds the configured maximum line length

#### Scenario: Leave indivisible operands intact
- **WHEN** an operand cannot be split at an operand boundary without changing KDIC tokens
- **THEN** formatting leaves that operand intact even if its line remains longer than the configured maximum

#### Scenario: Configure the maximum line length
- **WHEN** the user does not configure a maximum line length
- **THEN** the formatter uses a default of 120 columns
- **WHEN** the user configures a maximum line length
- **THEN** the formatter uses that value as the wrapping threshold

### Requirement: Preserve KDIC text and comments
Formatting SHALL preserve the order and spelling of all non-whitespace KDIC tokens and comments, and SHALL preserve comment order and association with their declarations or containing block while allowing blank lines to be inserted before leading comment groups.

#### Scenario: Preserve labels and comments
- **WHEN** a dictionary contains leading comments, a variable has a trailing label, or a block contains internal comments
- **THEN** formatting preserves the comment text, order, and association while allowing indentation and blank lines before leading comment groups to change

#### Scenario: Preserve derivation layout
- **WHEN** a derivation already spans multiple lines or contains nested rule calls
- **THEN** formatting preserves all existing line breaks and adds new ones only at safe operand boundaries as needed
- **AND** existing continuation operands align under the first operand of their call
- **AND** formatting does not reorder or change the spelling of any derivation token

#### Scenario: Separate leading comment groups
- **WHEN** one or more consecutive `//` comment-only lines appear inside a dictionary or variable block
- **THEN** formatting ensures one blank line before the group, without adding another if one is already present
- **AND** formatting does not split the group or insert a blank line between it and the declaration or closing brace it precedes
- **AND** trailing comments on declarations are not treated as leading comment groups
