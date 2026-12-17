# Spec Delta

## MODIFIED Requirements

### Requirement: Confirmation before overwriting
The extension SHALL ask the user to confirm before replacing an existing destination file, and SHALL NOT start Khiops if the user declines. If no replacement was authorized, the extension SHALL only create a new file, even when other operations run concurrently.

#### Scenario: Destination exists, user confirms
- **WHEN** the destination file exists and the user confirms the replacement
- **THEN** Khiops runs and, on success, the destination is replaced by the new dictionary

#### Scenario: Multi-file destination exists, user confirms
- **WHEN** the multi-file destination exists and the user confirms replacement
- **THEN** the extension processes all selected sources and replaces the destination only with a successfully checked combined result

#### Scenario: Destination exists, user declines
- **WHEN** the destination file exists and the user declines or dismisses the confirmation
- **THEN** Khiops is not run and the destination file is unchanged

#### Scenario: Destination appears during creation
- **WHEN** a single-source or multi-source destination was initially absent and another writer creates it before publication
- **THEN** the extension leaves the other writer's file unchanged, reports the conflict and does not open it as a successful result

### Requirement: No partial result
The extension SHALL let Khiops write each dictionary to a temporary location and SHALL publish the final result only after successful generation. For several sources, it SHALL combine successful outputs in selection order with one generated version header and require Khiops to accept the combined file before publication. Temporary files SHALL be removed once the operation ends, whatever its outcome.

#### Scenario: Failed run over an existing dictionary
- **WHEN** the user confirmed the replacement of an existing dictionary and the single-source run fails
- **THEN** the existing dictionary is unchanged

#### Scenario: Failed source in a multi-file creation
- **WHEN** a source fails but at least one other source succeeds and Khiops accepts the combined result
- **THEN** the extension reports the failed sources, logs their output and opens the published dictionary containing only the successes

#### Scenario: All multi-file runs fail
- **WHEN** no source succeeds
- **THEN** the extension reports the failures, logs their output and neither creates nor replaces the destination

#### Scenario: Duplicate generated names
- **WHEN** successful sources such as `Sales.csv` and `Sales.tsv` produce conflicting dictionaries named `Sales`
- **THEN** the extension reports the conflict without renaming or silently dropping definitions and publishes nothing

#### Scenario: Combined result rejected or check unavailable
- **WHEN** Khiops rejects the combined result or the final check cannot complete, even with save-time validation disabled
- **THEN** the extension reports the failure, makes the details available in the Khiops output channel and does not create, replace or open the destination

#### Scenario: Temporary files
- **WHEN** a run ends, successfully or not
- **THEN** no temporary scenario, output or dictionary file of that run remains

#### Scenario: Destination cannot be written
- **WHEN** Khiops succeeds but the destination cannot be written (read-only folder or file)
- **THEN** an error message gives the destination and the reason, and an existing destination is unchanged
