# Spec Delta

## ADDED Requirements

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
