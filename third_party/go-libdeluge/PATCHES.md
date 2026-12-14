# Local patches

This directory is a copy of [gdm85/go-libdeluge](https://github.com/gdm85/go-libdeluge) **v0.6.0**
(GPL-2.0, see `LICENSE`). Storm uses it through a `replace` directive in the root `go.mod`.

Only the library sources are copied (no tests, `delugecli`, `integration` or `scripts`).
The upstream files are unchanged.

## Added

- `file_priorities.go`: `(*Client).SetTorrentFilePriorities(id string, priorities []int64) error`.
  - Deluge 2: `core.set_torrent_options([id], {"file_priorities": [...]})`
  - Deluge 1.3: `core.set_torrent_file_priorities(id, [...])`

Upstream v0.6.0 has no way to set file priorities. To return to upstream, remove the
`replace` line from `go.mod` once a release with an equivalent method exists, and update Storm's call site.
