# Spec Delta

## MODIFIED Requirements

### Requirement: Dictionary creation entry points
The extension SHALL offer the command "Create Khiops Dictionary from Data" in the Explorer file context menu, the editor tab context menu and the Command Palette. The Explorer command SHALL accept one or more selected local data files other than `.kdic` files; the editor and Command Palette flows SHALL continue to accept one file.

#### Scenario: Data file selected
- **WHEN** the user right-clicks one local data file such as `Adult.txt` in the Explorer
- **THEN** the context menu contains the command

#### Scenario: Folder, dictionary or multiple selection
- **WHEN** the user right-clicks a folder or a `.kdic` file, or selects several eligible local data files
- **THEN** the Explorer context menu omits the command for folders and `.kdic` files and contains it for several eligible files

#### Scenario: Editor tab
- **WHEN** the user invokes the command from the context menu of an eligible file's editor tab
- **THEN** that tab's file is used, even if another editor is active

#### Scenario: Palette with an active file
- **WHEN** the user invokes the command from the Command Palette and an eligible local file is active
- **THEN** the active file is used

#### Scenario: Palette without an active file
- **WHEN** the user invokes the command from the Command Palette and no file is active
- **THEN** the extension offers a file picker to select one local file
- **AND** cancelling the picker starts no Khiops run and creates no dictionary

#### Scenario: Ineligible input
- **WHEN** any input in the selected set is not a local file or is a `.kdic` file
- **THEN** the extension explains that eligible local data files are required and does not run Khiops or create a dictionary

#### Scenario: Path contains a line break
- **WHEN** any source or destination path contains a carriage return or line feed
- **THEN** the extension shows an error explaining that the path cannot be used in a Khiops scenario
- **AND** Khiops is not started and the destination is unchanged

### Requirement: Dictionary destination
The extension SHALL write a single-source dictionary beside its source using the source file name with its extension replaced by `.kdic`, or with `.kdic` appended when it has none. For a multi-file creation, it SHALL write one combined dictionary named `dictionary.kdic` in the folder of the first selected source.

#### Scenario: File with an extension
- **WHEN** the user creates a dictionary from `/data/Adult.txt`
- **THEN** the dictionary is `/data/Adult.kdic`

#### Scenario: Several dots or no extension
- **WHEN** the user creates a dictionary from `/data/my.data.csv` or from `/data/census`
- **THEN** the dictionaries are `/data/my.data.kdic` and `/data/census.kdic`

#### Scenario: Several files selected
- **WHEN** the user creates a dictionary from files whose first selected source is `/data/part-a.csv`
- **THEN** the combined dictionary is `/data/dictionary.kdic`

### Requirement: Source header choice
For each source, the extension SHALL ask whether it has a header, explaining that a header supplies column names and that without one the first line is data. It SHALL pass each selected option to Khiops for that source.

#### Scenario: Header choices are applied per source
- **WHEN** the user selects different header options for multiple sources
- **THEN** each Khiops run uses the option chosen for its source

#### Scenario: Source has a header
- **WHEN** the user selects the header option for a source
- **THEN** Khiops is instructed to use the first line as column names

#### Scenario: Source has no header
- **WHEN** the user selects the no-header option for a source
- **THEN** Khiops is instructed to treat the first line as data

#### Scenario: Header choice cancelled
- **WHEN** the user dismisses any header choice in a multi-file creation
- **THEN** no Khiops run starts, no destination is created, and any existing destination remains unchanged

### Requirement: Dictionary built by Khiops
For a single source, the extension SHALL have Khiops build the dictionary from that data table with its "Build dictionary from data table" action, run in batch mode, and SHALL use the dictionary Khiops saves as is. For multiple sources, it SHALL build each dictionary from its source alone and combine the successful dictionary bodies in selection order, retaining one generated `#Khiops <version>` header at the start and omitting duplicate header lines.

#### Scenario: Successful creation
- **WHEN** Khiops builds a dictionary from the source file without reporting any error
- **THEN** the destination file contains the dictionary saved by Khiops
- **AND** the dictionary is opened in the editor

#### Scenario: Successful multi-file creation
- **WHEN** Khiops successfully builds dictionaries for multiple selected sources
- **THEN** the combined destination contains one Khiops-generated dictionary per successful source in selection order
- **AND** contains exactly one generated `#Khiops <version>` header line at the start
- **AND** the combined dictionary is opened in the editor

#### Scenario: Progress
- **WHEN** Khiops is running for one or more sources
- **THEN** a progress notification identifies the source currently being processed until its run ends

### Requirement: Confirmation before overwriting
The extension SHALL ask the user to confirm before replacing an existing destination file, and SHALL NOT start Khiops if the user declines.

#### Scenario: Destination exists, user confirms
- **WHEN** the single-file destination exists and the user confirms the replacement
- **THEN** Khiops runs and, on success, the destination is replaced by the new dictionary

#### Scenario: Multi-file destination exists, user confirms
- **WHEN** the multi-file destination exists and the user confirms the replacement
- **THEN** the extension processes all selected sources
- **AND** replaces the destination with the combined result if at least one source succeeds
- **AND** leaves the destination unchanged if every source fails

#### Scenario: Destination exists, user declines
- **WHEN** the destination exists and the user declines or dismisses the confirmation
- **THEN** Khiops is not run and the destination is unchanged

### Requirement: Khiops errors
For a single-file creation, the extension SHALL treat any `error` line in the Khiops output, including `fatal error`, as a failure, whatever the exit status. It SHALL show the first error and write the full Khiops output to the `Khiops` output channel. It SHALL NOT publish diagnostics.

#### Scenario: Unreadable data file
- **WHEN** Khiops reports `error : File … : Unable to open file` for the source file
- **THEN** an error message shows that error
- **AND** the full output is available in the `Khiops` output channel
- **AND** no destination file is created and no diagnostic is added to the Problems panel

#### Scenario: Error with a successful exit status
- **WHEN** Khiops reports an error such as an unwritable output file but exits with status 0
- **THEN** the run is a failure and the error is shown as above

#### Scenario: Several errors
- **WHEN** Khiops reports several errors for one source
- **THEN** the error message contains the first and tells how many others the output channel lists

### Requirement: Failure to run Khiops
For a single-file creation, the extension SHALL report as an error, and create nothing, a Khiops process that cannot be started, ends with a non-zero status without an `error` line, exceeds the time limit, or ends without having produced a dictionary file.

#### Scenario: Abnormal end
- **WHEN** Khiops exits with a non-zero status and no `error` line, or exits without producing a dictionary
- **THEN** an error message says that Khiops did not create the dictionary and refers to the `Khiops` output channel
- **AND** no destination file is created and an existing destination is unchanged

### Requirement: No partial result
For a single source, the extension SHALL let Khiops write its dictionary to a temporary location and SHALL copy it to the destination only after a run without errors. For multiple sources, it SHALL assemble and publish one destination after all source runs have ended, including only successful dictionaries, and only if at least one source succeeds. Temporary files SHALL be removed once the operation ends, whatever its outcome.

#### Scenario: Failed run over an existing dictionary
- **WHEN** the user confirmed replacement of an existing single-file dictionary and the Khiops run fails
- **THEN** the existing dictionary is unchanged

#### Scenario: Failed source in a multi-file creation
- **WHEN** Khiops reports an error, cannot complete a run, or produces no dictionary for one source while another source succeeds
- **THEN** the extension reports the failed source and continues processing the remaining sources
- **AND** the final destination contains only the dictionaries produced successfully
- **AND** the full failed-run output is available in the `Khiops` output channel
- **AND** the combined dictionary is opened in the editor

#### Scenario: All multi-file runs fail
- **WHEN** every selected source fails to produce a dictionary
- **THEN** the extension does not create or replace `dictionary.kdic` at the destination
- **AND** any existing destination remains unchanged
- **AND** the extension reports the failures and writes each run's full output to the `Khiops` output channel

#### Scenario: Temporary files
- **WHEN** a single or multi-file creation ends, successfully or not
- **THEN** no temporary scenario, output or dictionary file of that operation remains

#### Scenario: Destination cannot be written
- **WHEN** Khiops succeeds but the destination cannot be written
- **THEN** an error message gives the destination and the reason, and an existing destination is unchanged
