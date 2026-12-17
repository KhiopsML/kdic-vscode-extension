# Spec Delta

## REMOVED Requirements

### Requirement: Source header choice
**Reason**: Khiops can detect whether a source has a header.
**Migration**: Header presence is detected automatically during dictionary creation.

### Requirement: Source field-separator choice
**Reason**: Khiops can detect a source's field separator.
**Migration**: The separator is detected automatically during dictionary creation.

## ADDED Requirements

### Requirement: Automatic source format detection
The extension SHALL use Khiops's Detect File Format action for every source before building its dictionary. It SHALL use the detected header presence and field separator without prompting for either choice.

#### Scenario: Detecting one source
- **WHEN** the user creates a dictionary from one source file
- **THEN** the extension detects its format before building the dictionary and uses the detected header and separator without asking the user to choose them

#### Scenario: Detecting multiple sources
- **WHEN** the user creates a dictionary from multiple source files
- **THEN** the extension detects each source's format separately and uses that source's detected header and separator for its dictionary

#### Scenario: Detection fails for one source
- **WHEN** Khiops cannot detect a source's format
- **THEN** the extension reports the failure and the full Khiops output, does not ask for manual settings, and does not publish a dictionary for that source
- **AND** for a multi-file creation, the extension continues with the remaining sources and includes only successful results
- **AND** for a single-file creation, the destination is not created or replaced
