package storm

import (
	"fmt"
	deluge "github.com/gdm85/go-libdeluge"
	"net/http"
	"strings"
)

// TorrentOptionValues are the options of an existing torrent that can be edited.
// They match the options offered when adding a torrent.
// In a request, a nil field leaves that option unchanged.
type TorrentOptionValues struct {
	MaxDownloadSpeed          *float64
	MaxUploadSpeed            *float64
	MaxConnections            *int64
	MaxUploadSlots            *int64
	PrioritizeFirstLastPieces *bool
	StopAtRatio               *bool
	StopRatio                 *float64
	RemoveAtRatio             *bool
	MoveCompleted             *bool
	MoveCompletedPath         *string
}

// torrentOptionKeys are the Deluge 2 option keys read for TorrentOptionValues.
var torrentOptionKeys = []string{
	"max_download_speed",
	"max_upload_speed",
	"max_connections",
	"max_upload_slots",
	"prioritize_first_last_pieces",
	"stop_at_ratio",
	"stop_ratio",
	"remove_at_ratio",
	"move_completed",
	"move_completed_path",
}

// torrentOptionsClient is implemented by the patched go-libdeluge client (third_party/go-libdeluge).
type torrentOptionsClient interface {
	TorrentStatusKeys(id string, keys []string) (map[string]interface{}, error)
	SetTorrentOptionValues(id string, options map[string]interface{}) error
}

func optionsClient(conn deluge.DelugeClient) (torrentOptionsClient, error) {
	if err := requireV2Feature(conn, "Editing torrent options"); err != nil {
		return nil, err
	}
	client, ok := conn.(torrentOptionsClient)
	if !ok {
		return nil, fmt.Errorf("the Deluge client does not support torrent options")
	}
	return client, nil
}

// requireV2Feature rejects a request unless connected to a Deluge 2 daemon.
func requireV2Feature(conn deluge.DelugeClient, feature string) error {
	if _, ok := conn.(*deluge.ClientV2); !ok {
		return &Error{
			Code:    http.StatusNotImplemented,
			Message: fmt.Sprintf("%s requires Deluge 2 (DELUGE_RPC_VERSION=v2)", feature),
		}
	}
	return nil
}

func asFloat(v interface{}) (float64, bool) {
	switch n := v.(type) {
	case float32:
		return float64(n), true
	case float64:
		return n, true
	case int8:
		return float64(n), true
	case int16:
		return float64(n), true
	case int32:
		return float64(n), true
	case int64:
		return float64(n), true
	case int:
		return float64(n), true
	case uint8:
		return float64(n), true
	}
	return 0, false
}

func asBool(v interface{}) (bool, bool) {
	switch b := v.(type) {
	case bool:
		return b, true
	}
	if n, ok := asFloat(v); ok {
		return n != 0, true
	}
	return false, false
}

// optionValuesFromStatus converts raw Deluge status values to TorrentOptionValues.
// Options missing from the status are left nil.
func optionValuesFromStatus(raw map[string]interface{}) *TorrentOptionValues {
	var o TorrentOptionValues

	float := func(key string) *float64 {
		if n, ok := asFloat(raw[key]); ok {
			return &n
		}
		return nil
	}
	integer := func(key string) *int64 {
		if n, ok := asFloat(raw[key]); ok {
			i := int64(n)
			return &i
		}
		return nil
	}
	boolean := func(key string) *bool {
		if b, ok := asBool(raw[key]); ok {
			return &b
		}
		return nil
	}

	o.MaxDownloadSpeed = float("max_download_speed")
	o.MaxUploadSpeed = float("max_upload_speed")
	o.MaxConnections = integer("max_connections")
	o.MaxUploadSlots = integer("max_upload_slots")
	o.PrioritizeFirstLastPieces = boolean("prioritize_first_last_pieces")
	o.StopAtRatio = boolean("stop_at_ratio")
	o.StopRatio = float("stop_ratio")
	o.RemoveAtRatio = boolean("remove_at_ratio")
	o.MoveCompleted = boolean("move_completed")
	if s, ok := raw["move_completed_path"].(string); ok {
		o.MoveCompletedPath = &s
	}

	return &o
}

// Changes validates the request and returns the Deluge options to set.
func (o *TorrentOptionValues) Changes() (map[string]interface{}, error) {
	changes := map[string]interface{}{}
	bad := func(msg string) error {
		return &Error{Code: http.StatusBadRequest, Message: msg}
	}

	speed := func(key string, v *float64, name string) error {
		if v == nil {
			return nil
		}
		if *v < -1 {
			return bad(fmt.Sprintf("%s must be -1 (unlimited) or more", name))
		}
		changes[key] = *v
		return nil
	}
	count := func(key string, v *int64, name string) error {
		if v == nil {
			return nil
		}
		if *v < -1 {
			return bad(fmt.Sprintf("%s must be -1 (unlimited) or more", name))
		}
		changes[key] = *v
		return nil
	}
	flag := func(key string, v *bool) {
		if v != nil {
			changes[key] = *v
		}
	}

	if err := speed("max_download_speed", o.MaxDownloadSpeed, "Max download speed"); err != nil {
		return nil, err
	}
	if err := speed("max_upload_speed", o.MaxUploadSpeed, "Max upload speed"); err != nil {
		return nil, err
	}
	if err := count("max_connections", o.MaxConnections, "Max connections"); err != nil {
		return nil, err
	}
	if err := count("max_upload_slots", o.MaxUploadSlots, "Max upload slots"); err != nil {
		return nil, err
	}
	if o.StopRatio != nil {
		if *o.StopRatio < 0 {
			return nil, bad("Stop ratio must be 0 or more")
		}
		changes["stop_ratio"] = *o.StopRatio
	}
	if o.MoveCompletedPath != nil {
		path := strings.TrimSpace(*o.MoveCompletedPath)
		if path == "" && o.MoveCompleted != nil && *o.MoveCompleted {
			return nil, bad("A move completed path is required when Move Completed is on")
		}
		if path != "" {
			changes["move_completed_path"] = path
		}
	}

	flag("prioritize_first_last_pieces", o.PrioritizeFirstLastPieces)
	flag("stop_at_ratio", o.StopAtRatio)
	flag("remove_at_ratio", o.RemoveAtRatio)
	flag("move_completed", o.MoveCompleted)

	if len(changes) == 0 {
		return nil, bad("No options to change")
	}
	return changes, nil
}

// httpTorrentOptions returns the current editable options of a torrent.
func httpTorrentOptions(id string, conn deluge.DelugeClient, _ *http.Request) (interface{}, error) {
	client, err := optionsClient(conn)
	if err != nil {
		return nil, err
	}
	if _, err := lookupTorrent(id, conn); err != nil {
		return nil, err
	}

	raw, err := client.TorrentStatusKeys(id, torrentOptionKeys)
	if err != nil {
		return nil, err
	}
	return optionValuesFromStatus(raw), nil
}

// httpUpdateTorrentOptions changes the given options of a torrent. Options left out are unchanged.
func httpUpdateTorrentOptions(id string, conn deluge.DelugeClient, r *http.Request) (interface{}, error) {
	client, err := optionsClient(conn)
	if err != nil {
		return nil, err
	}

	var req TorrentOptionValues
	if err := Read(r, &req); err != nil {
		return nil, err
	}
	changes, err := req.Changes()
	if err != nil {
		return nil, err
	}

	if _, err := lookupTorrent(id, conn); err != nil {
		return nil, err
	}
	return nil, client.SetTorrentOptionValues(id, changes)
}

// httpReannounceTorrent asks the trackers of a torrent for new peers straight away.
func httpReannounceTorrent(id string, conn deluge.DelugeClient, _ *http.Request) (interface{}, error) {
	if _, err := lookupTorrent(id, conn); err != nil {
		return nil, err
	}
	return nil, conn.ForceReannounce([]string{id})
}
