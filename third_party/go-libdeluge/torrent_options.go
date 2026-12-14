// Storm patch for go-libdeluge v0.6.0 (not part of the upstream release).
// See PATCHES.md.
//
// This program is free software; you can redistribute it and/or
// modify it under the terms of the GNU General Public License
// as published by the Free Software Foundation; either version 2
// of the License, or (at your option) any later version.

package delugeclient

import (
	"sort"

	"github.com/gdm85/go-rencode"
)

// TorrentStatusKeys returns the requested status keys of a torrent as raw values.
// Strings are returned as string; numbers keep the type rencode decoded them to.
// Keys unknown to the daemon are left out of the result.
func (c *Client) TorrentStatusKeys(id string, keys []string) (map[string]interface{}, error) {
	var args rencode.List
	args.Add(id, sliceToRencodeList(keys))

	rd, err := c.rpcWithDictionaryResult("core.get_torrent_status", args, rencode.Dictionary{})
	if err != nil {
		return nil, err
	}

	result, err := rd.Zip()
	if err != nil {
		return nil, err
	}

	for k, v := range result {
		if b, ok := v.([]byte); ok {
			result[k] = string(b)
		}
	}

	return result, nil
}

// SetTorrentOptionValues sets torrent options by their Deluge key, for example "stop_ratio".
// Values must be bool, string, int64 or float64.
func (c *Client) SetTorrentOptionValues(id string, options map[string]interface{}) error {
	keys := make([]string, 0, len(options))
	for k := range options {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	var dict rencode.Dictionary
	for _, k := range keys {
		dict.Add(k, options[k])
	}

	var args rencode.List
	if c.v2daemon {
		args.Add(sliceToRencodeList([]string{id}), dict)
	} else {
		args.Add(id, dict)
	}

	resp, err := c.rpc("core.set_torrent_options", args, rencode.Dictionary{})
	if err != nil {
		return err
	}
	if resp.IsError() {
		return resp.RPCError
	}

	return nil
}
