# Spec Delta

## ADDED Requirements

### Requirement: Source field-separator choice
For each source, the extension SHALL ask for a field separator before running Khiops. An empty answer SHALL select the default tabulation; `S` SHALL select a space, and a single character such as `;`, `,` or another character SHALL select that separator. The extension SHALL apply the choice to the corresponding source.

#### Scenario: Default tabulation
- **WHEN** the user presses Return without entering a separator
- **THEN** Khiops uses tabulation for that source

#### Scenario: Space or custom separator
- **WHEN** the user enters `S`, `;`, `,` or another single character
- **THEN** Khiops uses respectively a space, semicolon, comma or that character as the source's field separator

#### Scenario: Separator choices for multiple sources
- **WHEN** the user chooses different separators for sources in a multi-file creation
- **THEN** each source is built using its own selected separator

#### Scenario: Separator choice cancelled
- **WHEN** the user dismisses a separator prompt for any source
- **THEN** no source run starts, no destination is created, and any existing destination remains unchanged

#### Scenario: Invalid separator length
- **WHEN** the user enters more than one character as a separator
- **THEN** the extension explains that one character is required and does not start Khiops until the value is corrected
