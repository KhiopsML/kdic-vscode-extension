# Spec Delta

## ADDED Requirements

### Requirement: Native validation outcome
The extension SHALL distinguish an accepted dictionary, a dictionary rejected by Khiops and a check that could not complete. Only a completed successful check without reported errors SHALL count as acceptance.

#### Scenario: Successful check without errors
- **WHEN** a current check completes successfully without recognized error messages, including a successful run with empty output
- **THEN** the extension clears previous native diagnostics for that document

#### Scenario: Rejection despite a successful exit
- **WHEN** Khiops reports a dictionary error but exits successfully
- **THEN** the extension publishes the corresponding native diagnostic rather than treating the document as accepted

#### Scenario: Inconclusive check
- **WHEN** a current check cannot be prepared or started, times out, is interrupted or exits unsuccessfully without a dictionary error
- **THEN** the extension warns that native validation could not complete and makes the reason available in the Khiops output channel even with debugging off
- **AND** it neither replaces native diagnostics with a successful empty result nor reports a process failure as an error in the dictionary
- **AND** built-in validation and the next eligible native check remain available

#### Scenario: Obsolete check fails
- **WHEN** the document was edited or closed, or its native validation was disabled or switched to a different executable before a failure arrived
- **THEN** the obsolete result provokes neither a new warning nor a diagnostic update
