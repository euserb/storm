package storm

import (
	"fmt"
	deluge "github.com/gdm85/go-libdeluge"
	"net/http"
	"strings"
)

// FilePriorityOption is a file priority choice as offered by the Deluge 2 UI.
type FilePriorityOption struct {
	Value int64
	Label string
}

const (
	FilePrioritySkip   int64 = 0
	FilePriorityLow    int64 = 1
	FilePriorityNormal int64 = 4
	FilePriorityHigh   int64 = 7
)

// FilePriorityOptions are the file priorities offered by the Deluge 2 UI (deluge/ui/common.py FILE_PRIORITY).
var FilePriorityOptions = []FilePriorityOption{
	{Value: FilePrioritySkip, Label: "Skip"},
	{Value: FilePriorityLow, Label: "Low"},
	{Value: FilePriorityNormal, Label: "Normal"},
	{Value: FilePriorityHigh, Label: "High"},
}

// isFilePriorityOption returns true if p is one of FilePriorityOptions.
func isFilePriorityOption(p int64) bool {
	for _, o := range FilePriorityOptions {
		if o.Value == p {
			return true
		}
	}
	return false
}

// normaliseFilePriority maps a raw libtorrent priority (0-7) to the option the Deluge 2 UI displays for it.
func normaliseFilePriority(p int64) int64 {
	switch {
	case p <= 0:
		return FilePrioritySkip
	case p < FilePriorityNormal:
		return FilePriorityLow
	case p == FilePriorityNormal:
		return FilePriorityNormal
	default:
		return FilePriorityHigh
	}
}

type TorrentFile struct {
	Index int64
	Path  string
	Size  int64
	// Progress of the file between 0 and 1
	Progress float32
	// Priority is normalised to one of FilePriorityOptions
	Priority int64
}

type TorrentFilesResponse struct {
	Files      []TorrentFile
	Priorities []FilePriorityOption
}

type SetFilePrioritiesRequest struct {
	// Files is the list of file indexes to update
	Files []int64
	// Priority is the new priority, one of FilePriorityOptions
	Priority int64
}

type MoveStorageRequest struct {
	Path string
}

// filePrioritySetter is implemented by the patched go-libdeluge client (third_party/go-libdeluge).
type filePrioritySetter interface {
	SetTorrentFilePriorities(id string, priorities []int64) error
}

// requireV2 rejects file priority requests unless connected to a Deluge 2 daemon.
func requireV2(conn deluge.DelugeClient) error {
	if _, ok := conn.(*deluge.ClientV2); !ok {
		return &Error{
			Code:    http.StatusNotImplemented,
			Message: "File priorities require Deluge 2 (DELUGE_RPC_VERSION=v2)",
		}
	}
	return nil
}

// lookupTorrent returns the status of a torrent, or a not found error if the torrent does not exist.
func lookupTorrent(id string, conn deluge.DelugeClient) (*deluge.TorrentStatus, error) {
	torrents, err := conn.TorrentsStatus(deluge.StateUnspecified, []string{id})
	if err != nil {
		return nil, err
	}

	status, ok := torrents[id]
	if !ok || status == nil {
		return nil, &Error{
			Code:    http.StatusNotFound,
			Message: fmt.Sprintf("Torrent %q does not exist", id),
		}
	}

	return status, nil
}

// currentFilePriorities returns one raw priority per file, using Normal where Deluge did not report a priority.
func currentFilePriorities(status *deluge.TorrentStatus) []int64 {
	priorities := make([]int64, len(status.Files))
	for i := range priorities {
		if i < len(status.FilePriorities) {
			priorities[i] = status.FilePriorities[i]
		} else {
			priorities[i] = FilePriorityNormal
		}
	}
	return priorities
}

// applyFilePriorities returns a copy of current with the given file indexes set to priority.
// All other files keep their current priority.
func applyFilePriorities(current []int64, files []int64, priority int64) ([]int64, error) {
	next := make([]int64, len(current))
	copy(next, current)

	for _, idx := range files {
		if idx < 0 || idx >= int64(len(next)) {
			return nil, &Error{
				Code:    http.StatusBadRequest,
				Message: fmt.Sprintf("Torrent has no file with index %d", idx),
			}
		}
		next[idx] = priority
	}

	return next, nil
}

// Validate checks the request independently of the torrent it applies to.
func (req *SetFilePrioritiesRequest) Validate() error {
	if !isFilePriorityOption(req.Priority) {
		return &Error{
			Code:    http.StatusBadRequest,
			Message: fmt.Sprintf("Priority %d is not valid. Valid priorities are 0 (Skip), 1 (Low), 4 (Normal), 7 (High)", req.Priority),
		}
	}
	if len(req.Files) == 0 {
		return &Error{
			Code:    http.StatusBadRequest,
			Message: "At least one file index is required",
		}
	}
	return nil
}

// httpTorrentFiles returns the files of a torrent with their progress and priority.
func httpTorrentFiles(id string, conn deluge.DelugeClient, _ *http.Request) (interface{}, error) {
	if err := requireV2(conn); err != nil {
		return nil, err
	}

	status, err := lookupTorrent(id, conn)
	if err != nil {
		return nil, err
	}

	priorities := currentFilePriorities(status)

	files := make([]TorrentFile, 0, len(status.Files))
	for _, f := range status.Files {
		file := TorrentFile{
			Index:    f.Index,
			Path:     f.Path,
			Size:     f.Size,
			Priority: FilePriorityNormal,
		}

		if f.Index >= 0 && f.Index < int64(len(status.FileProgress)) {
			file.Progress = status.FileProgress[f.Index]
		}
		if f.Index >= 0 && f.Index < int64(len(priorities)) {
			file.Priority = normaliseFilePriority(priorities[f.Index])
		}

		files = append(files, file)
	}

	return &TorrentFilesResponse{
		Files:      files,
		Priorities: FilePriorityOptions,
	}, nil
}

// httpSetFilePriorities sets the priority of one or more files of a torrent.
func httpSetFilePriorities(id string, conn deluge.DelugeClient, r *http.Request) (interface{}, error) {
	if err := requireV2(conn); err != nil {
		return nil, err
	}

	var req SetFilePrioritiesRequest
	if err := Read(r, &req); err != nil {
		return nil, err
	}

	if err := req.Validate(); err != nil {
		return nil, err
	}

	status, err := lookupTorrent(id, conn)
	if err != nil {
		return nil, err
	}

	if len(status.Files) == 0 {
		return nil, &Error{
			Code:    http.StatusConflict,
			Message: "The file list is not available until the torrent metadata has been downloaded",
		}
	}

	next, err := applyFilePriorities(currentFilePriorities(status), req.Files, req.Priority)
	if err != nil {
		return nil, err
	}

	setter, ok := conn.(filePrioritySetter)
	if !ok {
		return nil, fmt.Errorf("the Deluge client does not support setting file priorities")
	}

	return nil, setter.SetTorrentFilePriorities(id, next)
}

// httpMoveStorage asks Deluge to move the data of a torrent to a new download location.
func httpMoveStorage(id string, conn deluge.DelugeClient, r *http.Request) (interface{}, error) {
	var req MoveStorageRequest
	if err := Read(r, &req); err != nil {
		return nil, err
	}

	path := strings.TrimSpace(req.Path)
	if path == "" {
		return nil, &Error{
			Code:    http.StatusBadRequest,
			Message: "A destination path is required",
		}
	}

	if _, err := lookupTorrent(id, conn); err != nil {
		return nil, err
	}

	return nil, conn.MoveStorage([]string{id}, path)
}
