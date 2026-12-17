# KDIC editor support

## Purpose

Provide editing assistance for Khiops dictionary files in VS Code without requiring a Khiops installation.

## Scope and verification

- Highlighting and completion are editing aids, not proof that text is valid Khiops. Language reference: [Khiops dictionary files](https://khiops.org/api-docs/kdic/dictionary-files/).
- `scripts/completion-context-test.js`, `scripts/operand-completion-test.js` and `scripts/completion-test.js` cover the completion context, the variables an operand can name, and provider results with a VS Code mock; `scripts/kdic-formatter-test.js` and `scripts/kdic-formatting-provider-test.js` cover lossless formatting and its VS Code provider. `scripts/vscode-host-tests/` checks completion and hover in a real VS Code. Highlighting, snippets, and visual theme rendering have no automated tests.

## Requirements

### Requirement: Language registration and highlighting
The extension SHALL register `.kdic` files as the `kdic` language and provide a TextMate grammar for dictionary syntax.

#### Scenario: Dictionary tokens
- **WHEN** VS Code tokenizes a `.kdic` document
- **THEN** the grammar provides scopes for keywords, types, dictionary declarations, function calls, strings, backtick names, comments, metadata, numbers, `#Missing`, operators, and punctuation

### Requirement: Context-sensitive completion
The extension SHALL offer completion items according to the current document position, distinguishing comments and assignments from quoted text.

#### Scenario: Outside a block
- **WHEN** completion is requested outside a brace-delimited block and not after `Entity(` or `Table(`
- **THEN** the provider returns the `Dictionary`, `Root`, and `Unused` keyword entries

#### Scenario: Inside a block
- **WHEN** completion is requested inside a block and the current line prefix contains no unquoted assignment outside recognized metadata or a comment
- **THEN** the provider offers `Unused`, native and advanced types, and the registered derivation rules

#### Scenario: Derivation context
- **WHEN** completion is requested inside a block after an unquoted assignment `=` on the current line, excluding recognized metadata or a comment, and outside an operand or output name
- **THEN** the provider offers the registered derivation rules rather than type and `Unused` entries

#### Scenario: Relation target
- **WHEN** completion is requested immediately after `Entity(` or `Table(`, allowing whitespace
- **THEN** the provider offers actual dictionary names from the current document, excluding apparent declarations in comments, strings, metadata values and quoted identifiers
- **AND** selecting a name such as `Order Lines` inserts it between backquotes, with any internal backquotes doubled

#### Scenario: Comment marker
- **WHEN** the current line prefix contains an unquoted `//` comment marker, including after quoted text containing `//`
- **THEN** the provider returns no completion items

#### Scenario: Quoted text
- **WHEN** a `//` or `=` appears only inside a double-quoted string or backtick-quoted identifier, including strings with doubled quote characters or left unclosed at the cursor
- **THEN** it is not interpreted as a comment marker or assignment, and the normal suggestions are offered

#### Scenario: Metadata
- **WHEN** the block line prefix contains recognized metadata with `=` and no other unquoted assignment
- **THEN** the provider offers the normal non-derivation suggestions
- **WHEN** it also contains an unquoted assignment outside that metadata
- **THEN** the provider offers derivation rules rather than type and `Unused` entries

#### Scenario: Metadata key
- **WHEN** completion is requested inside a block right after an unquoted `<`, or after `<` and the start of a key, outside comments
- **THEN** the provider offers `DateFormat`, `TimeFormat`, `TimestampFormat`, and `TimestampTZFormat`, each expanding to the key with a quoted example format
- **WHEN** the line starts with a `Date`, `Time`, `Timestamp`, or `TimestampTZ` declaration, optionally after `Unused`
- **THEN** the key of that type is listed first and preselected
- **WHEN** the `<` is outside a block, or in a comment or quoted text
- **THEN** no metadata key is offered

The provider is also triggered by typing `<`.

#### Scenario: Missing value
- **WHEN** completion is requested inside a block, outside comments and quoted text, where an operand starts (right after `(` or `,`, also on a following line) in a call of a known rule whose parameter at that position is `Numerical`, a trailing `...` repeating the parameter before it
- **THEN** the provider also offers `#Missing`
- **WHEN** the position expects another type, is not the start of an operand, is outside any call, or the rule is unknown
- **THEN** `#Missing` is not offered
- **WHEN** the user has typed `#` or the start of `#Missing`
- **THEN** only `#Missing` is offered where it is possible, replacing what was typed, and nothing otherwise, including on a `#Khiops` header line

`#Missing` is not offered as the whole derivation of a variable, which Khiops rejects. The provider is also triggered by typing `#`.

#### Scenario: Variables as operands
- **WHEN** completion is requested where an operand starts in a call of a known rule (right after `(` or `,`, or after the scope operator `.`), in a derivation, outside comments and quoted text
- **THEN** the provider offers compatible variables of the dictionary Khiops resolves that operand in, including those declared below and those marked `Unused`, except the variable whose derivation is being written
- **AND** compatible variable blocks of that dictionary, named by the `Name` after their closing `}`, are offered with the detail `Block`
- **AND** the operands of a table or entity rule documented as secondary (aggregations, `TableSelection`, `GetValue*`, `GetBlock*`) get the variables of the dictionary the first operand's `Table(X)` or `Entity(X)` points to, while the others get those of the current dictionary
- **AND** each `.` before the operand goes one scope up, as in a derivation; more dots than scopes offers no variable
- **AND** known incompatible variables, blocks and nested rule results are omitted rather than ranked lower; an `any` input does not filter by type
- **AND** a name that must be written between backquotes is inserted with them; when the opening backquote was typed, the name replaces it and the closing one VS Code added
- **WHEN** the rule is not registered, its first operand does not resolve to a dictionary declared exactly once in the file, or the position is not the start of an operand
- **THEN** no variable is offered for an unresolved operand scope
- **WHEN** the user has typed a `.` that is not before a name (after a name, a quote or a number)
- **THEN** nothing is offered

The provider is also triggered by typing `.`. Variable completion has no editor-level cache: it scans the document each time, which takes under 1 ms for the median file of a corpus of 3,300 dictionaries and 8 ms at the 99th percentile.

#### Scenario: Large documents
- **WHEN** the document holds more than 1,000,000 characters
- **THEN** completion works from the current line only: no variables, no `#Missing` and no dictionary names are offered, and a `.` offers nothing, while keywords, types, derivation rules and metadata keys are still offered

### Requirement: Hover documentation
The extension SHALL show documentation for recognized keywords, types, and registered derivation-rule names.

#### Scenario: Derivation rule
- **WHEN** the user hovers a registered derivation-rule name
- **THEN** the hover includes its signature and documentation

### Requirement: Missing-value and rule behavior documentation
The extension SHALL describe the missing-value handling and other clarified rule behaviors from the target Khiops dictionary reference in rule completion documentation and hovers, and provide missing-value guidance in the `#Missing` completion item.

#### Scenario: Missing numerical value completion
- **WHEN** `#Missing` is offered as a numerical operand
- **THEN** its completion documentation explains comparison ordering and equality, `EQ(value, #Missing)`, and `RecodeMissing` as a way to replace a missing value

#### Scenario: Comparisons and conditions
- **WHEN** the user inspects completion documentation or hovers a numerical comparison, categorical comparison, logical operator, or conditional rule affected by the reference
- **THEN** the documentation describes the applicable behavior for missing numerical values or empty categorical values, including that a missing numerical condition is true

#### Scenario: Numerical statistics
- **WHEN** the user inspects completion documentation or hovers a numerical statistical rule affected by the reference
- **THEN** the documentation explains whether missing values are ignored and what happens when all values are missing, as specified for that rule

#### Scenario: Missing and out-of-range operands
- **WHEN** the user inspects completion documentation or hovers an affected indexing, selection, hash, conversion, search, predictor, interpretation, reinforcement, or table rule
- **THEN** the documentation describes the relevant missing or out-of-range operand behavior specified for that rule

#### Scenario: Date and time operands
- **WHEN** the user inspects completion documentation or hovers an affected date, time, timestamp, or timestamp-with-time-zone rule
- **THEN** the documentation states its applicable integer or fractional operand constraints and invalid-result behavior

#### Scenario: Unchanged editor and validator behavior
- **WHEN** a valid expression contains `#Missing` or an operand value that makes a rule return a missing or invalid result
- **THEN** this documentation change does not itself introduce a syntax error or change where completions are offered

### Requirement: Instance-building rule completion and hover
The extension SHALL offer each supported instance-building rule in derivation completion and show its documented signature and description on hover.

#### Scenario: Completing a supported rule
- **WHEN** completion is requested in a derivation where rule suggestions are available
- **THEN** the supported instance-building rules are offered with their rule category

#### Scenario: Hovering a supported rule
- **WHEN** the user hovers a supported instance-building rule name
- **THEN** the hover shows its signature and documentation, including its target dictionary and output mapping when applicable

### Requirement: Instance-building operand completion
The extension SHALL suggest operands from the dictionary in which each documented source operand is evaluated, and target variables for output names after `:`.

#### Scenario: Source operands from related tables
- **WHEN** completion is requested for a source operand of a supported instance-building rule that reads one or more related tables
- **THEN** suggestions come from the corresponding source-table dictionary or dictionaries, not an unrelated dictionary

#### Scenario: Output mapping
- **WHEN** completion is requested after `:` or a subsequent output comma in a supported instance-building rule
- **THEN** the provider offers only target variables from the dictionary declared by the containing `Entity` or `Table` variable or its designated mapped relation
- **AND** it does not offer source operands, blocks, derivation rules or `#Missing` in place of target names

#### Scenario: Unresolved source or target dictionary
- **WHEN** the dictionary for a source operand or output mapping cannot be determined unambiguously
- **THEN** the extension offers no variable suggestions for that operand
- **AND** at an unresolved output name it does not fall back to the rule catalogue

### Requirement: Snippets and editing configuration
The extension SHALL contribute KDIC snippets and language editing configuration.

#### Scenario: Dictionary snippet
- **WHEN** the user expands the `dict` snippet in a KDIC document
- **THEN** VS Code inserts a dictionary template with a variable and a closing `};`

#### Scenario: Format snippets
- **WHEN** the user expands `datefmt`, `timefmt`, `tsfmt`, or `tstzfmt`
- **THEN** VS Code inserts a `Date`, `Time`, `Timestamp`, or `TimestampTZ` variable followed by its format key and an editable format

#### Scenario: Comment and bracket support
- **WHEN** VS Code applies the KDIC language configuration
- **THEN** it uses `//` for line comments and provides the configured bracket, auto-closing, and indentation behavior

### Requirement: Format KDIC documents
The extension SHALL format a `.kdic` document through VS Code's Format Document action, using `tabSize` for indentation width and spaces for indentation regardless of `insertSpaces`, without requiring Khiops or another formatter.

#### Scenario: Format a dictionary
- **WHEN** the user requests Format Document for a `.kdic` file
- **THEN** dictionary bodies are indented one editor indentation level and dictionary braces remain at the outer level
- **AND** variable types are aligned within each dictionary or variable block, whether or not a declaration has the `Unused` prefix
- **AND** both variable-block braces align with the surrounding variable types
- **AND** member declarations reserve space for `Unused ` one editor indentation level past the braces, even when no member uses the prefix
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

#### Scenario: Align and separate leading comment groups
- **WHEN** one or more consecutive `//` comment-only lines appear inside a dictionary or variable block
- **THEN** each `//` aligns with the variable types at that nesting level, not with the optional `Unused` prefix
- **AND** formatting ensures one blank line before the group, without adding another if one is already present
- **AND** formatting does not split the group or insert a blank line between it and the declaration or closing brace it precedes
- **AND** trailing comments on declarations are not treated as leading comment groups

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

### Requirement: Stable layout after wrapping
Formatting SHALL align nested continuation operands to their final positions on the first invocation, without introducing built-in errors merely by wrapping a valid declaration.

#### Scenario: Outer break moves a nested call
- **WHEN** a width of 45 and tab size of 4 cause `Numerical x = Sum(12345678, Product(1,` followed by `2));` inside a dictionary to wrap before `Product`
- **THEN** the `2` aligns under the `1` of `Product` in the resulting text and a second format request produces no edits

#### Scenario: Shared declaration line
- **WHEN** a long derivation follows another declaration on the same line and the formatter wraps that derivation
- **THEN** the built-in validator does not report a new trailing-content error and a second format request produces no edits

## Known limitations

- The README lists `Dictionary` and `Root` as top-level completions; the provider also returns `Unused` there. The project owner confirmed that this extra suggestion is unwanted; the first scenario records the current behavior until it is corrected.
- TODO: TextMate tokenization tests for highlighting, and host tests for snippets.
