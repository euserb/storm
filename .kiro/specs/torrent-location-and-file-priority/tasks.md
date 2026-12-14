# Implementation Plan

- [x] 1. Vendor and patch go-libdeluge
  - [x] 1.1 Copy go-libdeluge v0.6.0 sources (non-test `.go`, `go.mod`, `go.sum`, `LICENSE`, `README.md`) into `third_party/go-libdeluge`
    - _Requirements: 4.2, 6.2_
  - [x] 1.2 Add `file_priorities.go` with `(*Client).SetTorrentFilePriorities(id string, priorities []int64) error` (v2: `core.set_torrent_options`, v1: `core.set_torrent_file_priorities`) and a `PATCHES.md` note
    - _Requirements: 4.2, 4.4_
  - [x] 1.3 Add `replace github.com/gdm85/go-libdeluge => ./third_party/go-libdeluge` to `go.mod`
    - _Requirements: 6.2_

- [x] 2. Backend endpoints
  - [x] 2.1 Create `methods_files.go` with request/response types, `lookupTorrent`, `requireV2`, `normalisePriority`, `httpTorrentFiles`, `httpSetFilePriorities`, `httpMoveStorage`
    - _Requirements: 2.1, 2.3, 3.3, 4.2, 4.4, 4.9, 6.1–6.9, 9.1, 9.2_
  - [x] 2.2 Register `GET /torrent/{id}/files`, `PUT /torrent/{id}/files/priority`, `POST /torrent/{id}/move` on `apiRouter` in `api.go`
    - _Requirements: 6.1–6.4_
  - [ ]* 2.3 Unit tests for validation and the priority merge (round-trip and idempotence properties)
    - _Requirements: 4.8, 4.9, 6.10_

- [x] 3. Frontend API and shared priority metadata
  - [x] 3.1 Add types and `torrentFiles`, `setFilePriorities`, `moveStorage` to `api.service.ts`
    - _Requirements: 3.3, 4.2, 2.1_
  - [x] 3.2 Add `file-priority.ts` with icon and class per priority value
    - _Requirements: 7.5_

- [x] 4. Move download location dialog
  - [x] 4.1 Create `torrent-location-dialog` component (ts/html/scss) and `TorrentLocationDialogService`
    - _Requirements: 1.2–1.4, 2.4–2.10, 7.1–7.4, 8.1, 8.4, 8.7_

- [x] 5. Files dialog
  - [x] 5.1 Create `torrent-files-dialog` component (ts/html/scss) and `TorrentFilesDialogService` with polling, loading, error and retry
    - _Requirements: 3.2–3.8_
  - [x] 5.2 Implement single-file priority change with optimistic update, pending state and rollback
    - _Requirements: 4.1–4.7_
  - [x] 5.3 Implement selection, select all, and sticky bulk action bar
    - _Requirements: 5.1–5.5, 8.6_
  - [x] 5.4 Responsive grid layout, name truncation/expansion, 44 px touch targets
    - _Requirements: 8.2–8.5, 8.7_

- [x] 6. Wire into the torrent card and module
  - [x] 6.1 Add Move and Files buttons to `torrent.component.html/ts/scss`, refresh card after move
    - _Requirements: 1.1, 2.4, 3.1, 7.2, 8.4, 8.8_
  - [x] 6.2 Declare new components in `app.module.ts`
    - _Requirements: 7.1_

- [x] 7. Checkpoint: review all changes for compile errors by reading (no build), then hand over for manual build and test
