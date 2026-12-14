# Design Document

## Overview

This feature adds two actions to each torrent card in Storm:

1. **Move**: change the download location. Storm calls Deluge's `core.move_storage`, and Deluge moves the existing data. Storm never touches the file system.
2. **Files**: list the files of a torrent and set a priority per file or for several files at once. The options are the Deluge 2 options Skip (0), Low (1), Normal (4) and High (7).

Both actions open a PrimeNG dynamic dialog. They follow the existing label dialog pattern: a component plus a `providedIn: 'root'` service with `open()`, the `t-dialog-responsive` style class, and `p-messages` for API errors.

### Library findings (`github.com/gdm85/go-libdeluge` v0.6.0)

| Need | Library support |
|---|---|
| Move storage | `MoveStorage(torrentIDs []string, dest string) error` on the `DelugeClient` interface. It calls `core.move_storage`. |
| Read files | `TorrentStatus` already has `Files []File{Index, Size, Offset, Path}`, `FilePriorities []int64` and `FileProgress []float32` (0..1). |
| Set file priorities | **Missing.** `Options` has no `FilePriorities` field, and the RPC helper is private. |

The library is vendored into `third_party/go-libdeluge` with a small patch, and `go.mod` uses a `replace` directive to point at it (see "Library patch").

### Deluge 2 behaviour that shapes the design

- `core.set_torrent_options([id], {"file_priorities": [...]})` needs a priority for **every** file. The list is applied only if its length equals the number of files. Otherwise Deluge silently keeps the current priorities.
- The Deluge 2 UI labels stored values as follows: 0 Skip, 1–3 Low, 4 Normal, 5–7 High (`deluge/ui/common.py FILE_PRIORITY`).
- `core.move_storage` does not raise when the move fails. Deluge logs a warning, and the torrent ends up in the Error state. Storm can only report errors that are raised synchronously, such as an unknown torrent.
- A magnet torrent without metadata has no files yet.

## Architecture

```mermaid
sequenceDiagram
    participant Card as Torrent card
    participant Dlg as Dialog (Move / Files)
    participant Api as ApiService
    participant Storm as Storm API (Go)
    participant Deluge as Deluge 2 daemon

    Card->>Dlg: open(hash, torrent)
    Note over Dlg: Files dialog polls every 2 s
    Dlg->>Api: torrentFiles(id)
    Api->>Storm: GET /api/torrent/{id}/files
    Storm->>Deluge: core.get_torrents_status({id})
    Storm-->>Api: {Files, Priorities}
    Dlg->>Api: setFilePriorities(id, {Files, Priority})
    Api->>Storm: PUT /api/torrent/{id}/files/priority
    Storm->>Deluge: core.get_torrents_status({id})
    Storm->>Deluge: core.set_torrent_options([id], {file_priorities: full list})
    Dlg->>Api: moveStorage(id, {Path})
    Api->>Storm: POST /api/torrent/{id}/move
    Storm->>Deluge: core.move_storage([id], path)
```

## Components and Interfaces

### Backend

New file `methods_files.go` in package `storm`. All routes are registered on `apiRouter` in `api.go`, so they get the existing logging and API key middleware (Req 6.4).

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/torrent/{id}/files` | – | `200 TorrentFilesResponse` |
| PUT | `/api/torrent/{id}/files/priority` | `SetFilePrioritiesRequest` | `204` |
| POST | `/api/torrent/{id}/move` | `MoveStorageRequest` | `204` |

```go
type FilePriorityOption struct { Value int64; Label string }      // Skip/Low/Normal/High
type TorrentFile struct {
    Index    int64
    Path     string
    Size     int64
    Progress float32 // 0..1 as reported by Deluge
    Priority int64   // normalised to an option value (0, 1, 4, 7)
}
type TorrentFilesResponse struct { Files []TorrentFile; Priorities []FilePriorityOption }
type SetFilePrioritiesRequest struct { Files []int64; Priority int64 }
type MoveStorageRequest struct { Path string }
```

Handlers:

- `lookupTorrent(id, conn)` calls `conn.TorrentsStatus("", []string{id})`. It returns `404` if the hash is missing from the result (Req 6.8). The single-torrent `TorrentStatus` call returns an empty status for unknown IDs, so it can't be used for this check.
- `requireV2(conn)` returns `501 "File priorities require Deluge 2 (DELUGE_RPC_VERSION=v2)"` unless the connection is `*deluge.ClientV2` (Req 9.1).
- `httpTorrentFiles` maps `Files[i]` to `TorrentFile`. It takes progress from `FileProgress[Index]` and the priority from `normalisePriority(FilePriorities[Index])`. A missing priority defaults to Normal (4).
- `httpSetFilePriorities` runs these steps in order:
  1. Decode the body.
  2. Check that the priority is one of 0, 1, 4 or 7. Otherwise return 400 (Req 6.5).
  3. Check that `Files` is non-empty. Otherwise return 400.
  4. Look up the torrent. Return 404 if it doesn't exist.
  5. If the torrent has no files, return 409 "metadata not available yet".
  6. Check each index against the file count. Return 400 for an index that doesn't exist (Req 6.6).
  7. Copy the current `FilePriorities` to a list of length `len(Files)`, filling gaps with 4, and overwrite only the requested indices (Req 4.4).
  8. Call `SetTorrentFilePriorities(id, list)`.

  Because the request overwrites only the given indices on top of the current state, sending the same request twice gives the same result (Req 4.9).
- `httpMoveStorage` decodes the body and trims the path. It returns 400 if the path is empty (Req 6.7) and 404 if the torrent doesn't exist. Otherwise it calls `conn.MoveStorage([]string{id}, path)`, which works on v1 and v2 (Req 2.1–2.3, 9.2).

### Library patch (`third_party/go-libdeluge`)

The patch copies the v0.6.0 library sources and the `LICENSE` file (GPL-2.0), without tests, `delugecli`, `integration` or `scripts`. It adds one file, `file_priorities.go`:

```go
// SetTorrentFilePriorities sets the priority of every file of a torrent.
// priorities must contain one entry per file, in file index order.
func (c *Client) SetTorrentFilePriorities(id string, priorities []int64) error
```

On v2 the method sends `core.set_torrent_options([id], {"file_priorities": rencode.List})`. On v1 it sends `core.set_torrent_file_priorities(id, list)`, which exists in 1.3. Storm still blocks v1 for priorities because the labels differ. The priorities are converted to a `rencode.List`, because the rencode encoder doesn't accept Go slices.

`go.mod` gets `replace github.com/gdm85/go-libdeluge => ./third_party/go-libdeluge`. The Dockerfile already runs `COPY . .`, so the vendored folder is included in the image.

Storm reaches the method through a small interface assertion, so the library's `DelugeClient` interface stays unchanged:

```go
type filePrioritySetter interface { SetTorrentFilePriorities(id string, p []int64) error }
```

`*deluge.ClientV2` embeds `Client`, so the method is promoted to it.

### Frontend

#### `api.service.ts` additions

```ts
export interface TorrentFile { Index: number; Path: string; Size: number; Progress: number; Priority: number; }
export interface FilePriorityOption { Value: number; Label: string; }
export interface TorrentFiles { Files: TorrentFile[]; Priorities: FilePriorityOption[]; }
export interface SetFilePrioritiesRequest { Files: number[]; Priority: number; }
export interface MoveStorageRequest { Path: string; }

torrentFiles(id): Observable<TorrentFiles>                 // GET  torrent/{id}/files
setFilePriorities(id, req): Observable<void>               // PUT  torrent/{id}/files/priority
moveStorage(id, req): Observable<void>                     // POST torrent/{id}/move
```

#### `file-priority.ts`

This file maps a priority value to an icon and a CSS class. Rows and the bulk control both use it, so they look the same (Req 7.5).

| Value | Label | Icon | Class |
|---|---|---|---|
| 0 | Skip | `fas fa-ban` | `t-priority-skip` (muted) |
| 1 | Low | `fas fa-arrow-down` | `t-priority-low` |
| 4 | Normal | `fas fa-minus` | `t-priority-normal` |
| 7 | High | `fas fa-arrow-up` | `t-priority-high` (theme `--primary-color`) |

#### Torrent card (`torrent.component`)

The card gets two new text buttons in `.t-controls`, before Pause:

- `far fa-folder-open`, tooltip "Move".
- `fas fa-list-ul`, tooltip "Files".

Both use `pButton pRipple class="p-button-text"`, the same as Pause and Remove (Req 1.1, 3.1, 7.2). `.t-controls` is set to `white-space: nowrap; flex-shrink: 0` so the buttons stay on one row. The info line already wraps, which keeps the card free of horizontal scrolling (Req 8.8). On a Mobile_Viewport every `.t-controls` button gets a minimum size of 44 × 44 px (Req 8.4). This also applies to Pause and Remove, so all card buttons stay the same size.

After the Move dialog closes with a new path, the card re-fetches the torrent through the existing `refreshAfter` helper, so the Moving state appears immediately (Req 2.4).

#### `TorrentLocationDialogComponent` and `TorrentLocationDialogService`

- `open(id, name, currentLocation): Observable<string | undefined>` with header "Move Download Location" and style class `t-dialog-responsive` (Req 8.1).
- The content shows:
  - The torrent name.
  - A `pInputText` with the folder icon, pre-filled with `DownloadLocation`.
  - A hint: "Deluge moves the existing data to this folder."
  - `p-messages` for errors.
  - The Move and Cancel buttons, laid out like the add-torrent dialogs.
- `canSubmit` is true only when the trimmed path is non-empty, differs from the current location, and no request is running (Req 2.6, 2.7, 2.9).
- While the request runs, the submit icon shows `fa-spin fas fa-spinner`, as in `AddTorrentDialogComponentDirective`. An error keeps the dialog open and shows `ApiException.message` (Req 2.8). Success closes the dialog with the new path. Cancel closes it without a request (Req 2.10).
- Mobile: at 750 px or less, the button row becomes a column of full-width buttons with a 44 px minimum height.

#### `TorrentFilesDialogComponent` and `TorrentFilesDialogService`

- `open(id, name)` with header "Files" and style classes `t-dialog-responsive t-files-dialog`.
- Polling: `timer(0, 2000).pipe(exhaustMap(() => api.torrentFiles(id)))`. The 2 s interval is the same as `app.component` (Req 3.8). An error ends the subscription and shows `p-messages` plus a Retry button. Retry restarts polling (Req 3.6, 3.7). `ngOnDestroy` unsubscribes.
- State:
  - `files` sorted by `Path`.
  - `selected: Set<number>` of indices.
  - `pending: Set<number>`.
  - `expanded: Set<number>` for wrapped names.

  These are keyed by index, so a refresh or a layout change between mobile and desktop keeps the selection and the expanded state (Req 8.7). When a poll response arrives, a file in `pending` keeps its local priority, so the change doesn't flicker.
- Single change: the row's `p-dropdown` binds `[ngModel]="file.Priority"` and reacts to `(onChange)`. The handler:
  1. Saves the previous value.
  2. Sets the new value optimistically and adds the index to `pending`, which disables that dropdown (Req 4.6).
  3. Calls `setFilePriorities(id, {Files: [i], Priority})`.
  4. On error, restores the previous value and shows the message (Req 4.5).
- Bulk change: a sticky bar shows the selected count, a priority `p-dropdown` and a "Clear selection" text button. The bar uses `position: sticky; top: 0` inside the scrolling dialog content (Req 5.2, 8.6). It sends a single request with all selected indices (Req 5.3). Success clears the selection (Req 5.4). An error restores every previous value and keeps the selection (Req 5.5).
- Selecting: each row starts with a 44 × 44 px hit area holding a read-only `p-checkbox`, and the hit area toggles the selection. A "Select all" header row works the same way.
- Row layout uses CSS grid:
  - Desktop: `select | name | size | progress | priority`.
  - Mobile (750 px or less): `select | name` on the first line, `size + % | priority` on the second, and a full-width progress bar on the third. There is no horizontal scroll (Req 8.2).
- Name: the file name on one line with an ellipsis, and the folder path muted below it. Tapping the name toggles the full wrapped name, and the `title` attribute shows the full path (Req 8.3).
- Skip rows get `t-file-skipped` (opacity .45) (Req 4.7).
- Progress shows `Progress * 100` as a percentage with `number: '1.0-1'`, plus a 4 px `p-progressBar` (Req 3.4).
- Size uses the `filesize` pipe.
- Dropdowns use `appendTo="body"` so the dialog doesn't clip them. On mobile they are full-width with a 44 px minimum height (Req 8.4, 8.5).
- Loading: `p-progressSpinner` until the first response arrives (Req 3.5). If the torrent has no files yet (magnet without metadata), the dialog shows "File list is not available until the torrent metadata has been downloaded."

`app.module.ts` declares both new components. No new PrimeNG modules are needed: Dropdown, Checkbox, ProgressBar, ProgressSpinner, Messages, InputText, Button and Tooltip are already imported.

## Data Models

The Deluge `TorrentStatus` already flows to the UI. The new types are listed above. Priority values on the wire are integers. The UI shows the label from `Priorities` that matches the integer, as sent by the backend.

## Error Handling

| Case | Status | Message |
|---|---|---|
| Unknown torrent | 404 | `Torrent "<id>" does not exist` |
| Empty move path | 400 | `A destination path is required` |
| Priority not one of 0, 1, 4, 7 | 400 | `Priority <n> is not valid. Valid priorities are 0 (Skip), 1 (Low), 4 (Normal), 7 (High)` |
| No files in the request | 400 | `At least one file index is required` |
| File index out of range | 400 | `Torrent has no file with index <n>` |
| No metadata yet | 409 | `The file list is not available until the torrent metadata has been downloaded` |
| Deluge v1 for file endpoints | 501 | `File priorities require Deluge 2 (DELUGE_RPC_VERSION=v2)` |
| Deluge RPC error | 500 | Existing `RPCError` mapping |

The frontend shows every error through `ApiException.message` in `p-messages`.

## Testing Strategy

The user builds the project and tests it manually, so no automated tests are added in this change (the tasks for them are marked optional). Manual checks:

1. Move a paused and a downloading torrent. The card shows Moving, and the Move dialog then shows the new path.
2. Submit an empty or unchanged path and confirm the button is disabled.
3. Open Files on a multi-file torrent. Set one file to Skip and confirm the other files keep their priorities.
4. Select several files, apply High, and confirm the selection clears.
5. Stop Deluge, change a priority, and confirm the value is restored and the error is shown.
6. Repeat the checks at 375 px width (phone): no horizontal scroll, stacked rows, the bulk bar stays visible while scrolling, and the buttons are easy to tap.
