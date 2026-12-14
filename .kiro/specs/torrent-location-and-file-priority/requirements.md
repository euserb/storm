# Requirements Document

## Introduction

Storm is a Go backend with an Angular (PrimeNG and PrimeFlex) frontend that controls a Deluge daemon. This feature adds two capabilities to the Storm UI:

1. Editing the download location of a torrent after the torrent has been added.
2. Setting the download priority of each file inside a torrent, using the same priority options as Deluge.

Both capabilities extend the existing torrent card and torrent details dialog, and reuse the existing dialog patterns (for example the label edit dialog). The existing visual design language (PrimeNG cards, buttons, tooltips, Font Awesome icons, PrimeFlex layout) must be preserved, and both capabilities must be comfortable to use on mobile screens.

The existing backend already exposes `PUT /api/torrent/{id}` (torrent options). The design phase will determine which new endpoints are needed to move torrent storage and to list and prioritise files.

File priorities target Deluge 2.x (`DELUGE_RPC_VERSION=v2`). Deluge 1.3 uses a different set of priorities and a different RPC call, so it is out of scope for file priorities. Moving storage works with both versions.

## Glossary

- **Storm_UI**: The Angular frontend located in `frontend/src/app`.
- **Storm_API**: The Go HTTP backend that exposes `/api` endpoints and forwards calls to the Deluge_Daemon.
- **Deluge_Daemon**: The Deluge server that Storm_API communicates with.
- **Torrent**: A torrent managed by the Deluge_Daemon and displayed as a card in Storm_UI.
- **Download_Location**: The directory path in which the Deluge_Daemon stores the data of a Torrent.
- **Location_Dialog**: The Storm_UI dialog used to view and edit the Download_Location of one Torrent.
- **File_List**: The Storm_UI view that lists the files of one Torrent together with the priority of each file.
- **Torrent_File**: A single file contained in a Torrent, identified by its path relative to the Torrent root and its index.
- **File_Priority**: The download priority of a Torrent_File. The allowed values are the Priority_Options.
- **Priority_Options**: The file priority choices offered by the Deluge 2.x UI: Skip (0), Low (1), Normal (4), High (7). Deluge 2 displays other stored values as 1–3 Low and 5–7 High.
- **Skip**: The File_Priority with value 0, meaning the Torrent_File is not downloaded.
- **Mobile_Viewport**: A viewport no wider than 750 px, matching the breakpoint already used by `.t-dialog-responsive` and other Storm_UI styles.
- **Design_Language**: The existing Storm_UI visual conventions: PrimeNG components, PrimeFlex layout utilities, Font Awesome icons, text-style buttons, and tooltips on icon buttons.

## Requirements

### Requirement 1: Open the location editor

**User Story:** As a user, I want to open a location editor from a torrent, so that I can change where the torrent is stored.

#### Acceptance Criteria

1. THE Storm_UI SHALL display an edit-location control on each Torrent card, styled as a text button with a Font Awesome icon and a tooltip, consistent with the existing pause and remove controls.
2. WHEN the user activates the edit-location control, THE Storm_UI SHALL open the Location_Dialog for that Torrent.
3. WHEN the Location_Dialog opens, THE Storm_UI SHALL pre-fill the input with the current Download_Location of the Torrent.
4. WHEN the Location_Dialog opens, THE Storm_UI SHALL display the name of the Torrent in the dialog.

### Requirement 2: Change the download location

**User Story:** As a user, I want to enter a new download location for an existing torrent, so that the torrent data is moved to the directory I choose.

#### Acceptance Criteria

1. WHEN the user submits a new Download_Location in the Location_Dialog, THE Storm_API SHALL call the move storage operation of the Deluge_Daemon API with the Torrent and the submitted path.
2. WHEN the Deluge_Daemon receives the move storage request, THE Deluge_Daemon SHALL move the existing data of the Torrent to the submitted path.
3. THE Storm_API SHALL delegate all movement of Torrent data to the Deluge_Daemon and perform no file system operations on the Torrent data.
4. WHEN the Deluge_Daemon accepts the move request, THE Storm_UI SHALL close the Location_Dialog and refresh the Torrent card, which shows the Moving state while Deluge_Daemon moves the data.
5. WHEN the move completes, THE Storm_UI SHALL display the new Download_Location in the Location_Dialog the next time the dialog opens.
6. IF the submitted Download_Location is empty or contains only whitespace, THEN THE Storm_UI SHALL disable the submit control and keep the Location_Dialog open.
7. IF the submitted Download_Location is identical to the current Download_Location, THEN THE Storm_UI SHALL disable the submit control.
8. IF the Storm_API or the Deluge_Daemon returns an error for the move request, THEN THE Storm_UI SHALL keep the Location_Dialog open and display the error message returned.
9. WHILE a move request is in progress, THE Storm_UI SHALL disable the submit control and display a loading indicator on the submit control.
10. WHEN the user cancels the Location_Dialog, THE Storm_UI SHALL close the dialog without sending a move request.

### Requirement 3: Open the file list

**User Story:** As a user, I want to see all files in a torrent, so that I can decide which files to download.

#### Acceptance Criteria

1. THE Storm_UI SHALL provide a control on each Torrent card that opens the File_List for that Torrent.
2. WHEN the user activates the file list control, THE Storm_UI SHALL display the File_List for the Torrent.
3. WHEN the File_List opens, THE Storm_API SHALL return the Torrent_Files of the Torrent, each with path, size, download progress and File_Priority.
4. THE File_List SHALL display, for each Torrent_File, the file name, the file size in human-readable units, the download progress as a percentage, and the current File_Priority.
5. WHILE the Torrent_Files are loading, THE File_List SHALL display a loading indicator.
6. IF the Torrent_Files cannot be loaded, THEN THE File_List SHALL display the error message and a retry control.
7. WHEN the user activates the retry control, THE File_List SHALL request the Torrent_Files again.
8. WHILE the File_List is open, THE Storm_UI SHALL refresh the download progress of each Torrent_File at the same interval the Storm_UI uses to refresh Torrent data.

### Requirement 4: Prioritise individual files

**User Story:** As a user, I want to set the download priority of each file, so that I can control which files are downloaded first or not at all.

#### Acceptance Criteria

1. THE File_List SHALL offer exactly the Priority_Options for each Torrent_File, with the same labels as the Deluge 2 UI: Skip, Low, Normal and High.
2. WHEN the user selects a File_Priority for a Torrent_File, THE Storm_API SHALL set that File_Priority on the Deluge_Daemon for that Torrent_File.
3. WHEN the Deluge_Daemon accepts the change, THE File_List SHALL display the new File_Priority for the Torrent_File.
4. WHEN the user changes the File_Priority of one Torrent_File, THE Storm_API SHALL preserve the File_Priority of every other Torrent_File in the Torrent.
5. IF the Storm_API or the Deluge_Daemon returns an error for a priority change, THEN THE File_List SHALL restore the previous File_Priority for the Torrent_File and display the error message.
6. WHILE a priority change is in progress for a Torrent_File, THE File_List SHALL disable the priority control of that Torrent_File.
7. WHEN the user sets a File_Priority of Skip, THE File_List SHALL render that Torrent_File in a visually distinct muted style.
8. FOR ALL Torrents, setting the File_Priority of a Torrent_File to a value and then reading the File_Priority from the Storm_API SHALL return the same value (round-trip property).
9. FOR ALL Torrents, setting the same File_Priority on a Torrent_File twice SHALL leave the File_Priority of all Torrent_Files identical to the state after the first change (idempotence property).

### Requirement 5: Prioritise several files at once

**User Story:** As a user, I want to change the priority of many files in one action, so that I can handle torrents with many files quickly.

#### Acceptance Criteria

1. THE File_List SHALL allow the user to select multiple Torrent_Files.
2. WHEN at least one Torrent_File is selected, THE File_List SHALL display a bulk action control offering the same Priority_Options as the individual file controls.
3. WHEN the user chooses a File_Priority in the bulk action control, THE Storm_API SHALL set that File_Priority on every selected Torrent_File in a single request to the Deluge_Daemon.
4. WHEN the bulk change completes, THE File_List SHALL display the new File_Priority for every selected Torrent_File and clear the selection.
5. IF the bulk change fails, THEN THE File_List SHALL keep the previous File_Priority values, keep the selection and display the error message.

### Requirement 6: Backend API for location and file priority

**User Story:** As a frontend developer, I want well-defined API endpoints, so that the Storm_UI can read files and change location and priority.

#### Acceptance Criteria

1. THE Storm_API SHALL expose an authenticated endpoint that returns the Torrent_Files of a Torrent, with path, size, progress and File_Priority for each Torrent_File.
2. THE Storm_API SHALL expose an authenticated endpoint that sets the File_Priority of one or more Torrent_Files of a Torrent.
3. THE Storm_API SHALL expose an authenticated endpoint that moves the storage of a Torrent to a given path.
4. THE Storm_API SHALL apply the same API key authentication and request logging to the new endpoints as to the existing `/api` endpoints.
5. IF a request for a File_Priority change contains a value that is not one of the Priority_Options, THEN THE Storm_API SHALL respond with HTTP status 400 and a descriptive message.
6. IF a request for a File_Priority change contains a Torrent_File index that does not exist in the Torrent, THEN THE Storm_API SHALL respond with HTTP status 400 and a descriptive message.
7. IF a request for a location change contains an empty path, THEN THE Storm_API SHALL respond with HTTP status 400 and a descriptive message.
8. IF the requested Torrent does not exist, THEN THE Storm_API SHALL respond with HTTP status 404 and a descriptive message.
9. THE Storm_API SHALL encode and decode the new request and response bodies as JSON.
10. FOR ALL valid File_Priority request bodies, decoding then encoding then decoding SHALL produce an equivalent request (round-trip property).

### Requirement 7: Consistent design language

**User Story:** As a user, I want the new features to look like the rest of Storm, so that the interface feels cohesive.

#### Acceptance Criteria

1. THE Storm_UI SHALL build the Location_Dialog and the File_List from PrimeNG components and PrimeFlex utilities already used in the project.
2. THE Storm_UI SHALL use Font Awesome icons, text-style buttons and tooltips for new icon-only controls, consistent with the existing Torrent card controls.
3. THE Storm_UI SHALL use the same colour theme, spacing scale, typography and dialog styling as the existing torrent details dialog and label edit dialog.
4. THE Storm_UI SHALL take colours for the Location_Dialog and the File_List from the active PrimeNG theme variables (currently `bootstrap4-dark-blue`) and the existing `styles.scss` button colours, without hard-coding a separate palette.
5. THE Storm_UI SHALL display each File_Priority with a consistent icon and colour that is the same in the File_List rows and in the bulk action control.

### Requirement 8: Mobile usability

**User Story:** As a mobile user, I want to manage location and file priorities on my phone, so that I can control downloads without a desktop.

#### Acceptance Criteria

1. WHILE the viewport is a Mobile_Viewport, THE Location_Dialog SHALL occupy the full viewport width and the submit and cancel controls SHALL be stacked or full-width.
2. WHILE the viewport is a Mobile_Viewport, THE File_List SHALL render each Torrent_File as a stacked row with the file name, size, progress and priority control, without horizontal scrolling.
3. WHILE the viewport is a Mobile_Viewport, THE File_List SHALL wrap long file names onto multiple lines or truncate them with an ellipsis, with the full name available on activation of the name.
4. THE Storm_UI SHALL render every new interactive control with a touch target of at least 44 px by 44 px.
5. WHILE the viewport is a Mobile_Viewport, THE Storm_UI SHALL use a selection control for File_Priority that opens the list of Priority_Options with one tap and applies a choice with one more tap.
6. WHILE the viewport is a Mobile_Viewport and at least one Torrent_File is selected, THE File_List SHALL keep the bulk action control visible without scrolling to the top of the list.
7. WHEN the viewport width changes between a Mobile_Viewport and a wider viewport, THE Storm_UI SHALL re-render the Location_Dialog and File_List in the matching layout without losing the current input or selection.
8. WHILE the viewport is a Mobile_Viewport, THE Storm_UI SHALL display the new controls on the Torrent card without causing horizontal scrolling of the card.

### Requirement 9: Deluge version support

**User Story:** As a Storm user on Deluge 1.3, I want a clear message instead of wrong priority labels, so that I know file priorities are not available for my setup.

#### Acceptance Criteria

1. IF Storm_API is connected with `DELUGE_RPC_VERSION=v1` and a file list or File_Priority request is made, THEN THE Storm_API SHALL respond with HTTP status 501 and a message stating that file priorities require Deluge 2.
2. THE Storm_API SHALL support the move storage request with both `DELUGE_RPC_VERSION=v1` and `DELUGE_RPC_VERSION=v2`.
