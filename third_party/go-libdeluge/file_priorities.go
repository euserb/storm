// Storm patch for go-libdeluge v0.6.0 (not part of the upstream release).
// See PATCHES.md.
//
// This program is free software; you can redistribute it and/or
// modify it under the terms of the GNU General Public License
// as published by the Free Software Foundation; either version 2
// of the License, or (at your option) any later version.

package delugeclient

import (
	"github.com/gdm85/go-rencode"
)

// SetTorrentFilePriorities sets the download priority of every file of the torrent with the given hash.
// priorities must contain exactly one entry per file, in file index order;
// Deluge ignores the request when the length does not match the number of files.
func (c *Client) SetTorrentFilePriorities(id string, priorities []int64) error {
	var list rencode.List
	for _, p := range priorities {
		list.Add(p)
	}

	var (
		method string
		args   rencode.List
	)

	if c.v2daemon {
		var options rencode.Dictionary
		options.Add("file_priorities", list)

		method = "core.set_torrent_options"
		args.Add(sliceToRencodeList([]string{id}), options)
	} else {
		method = "core.set_torrent_file_priorities"
		args.Add(id, list)
	}

	resp, err := c.rpc(method, args, rencode.Dictionary{})
	if err != nil {
		return err
	}
	if resp.IsError() {
		return resp.RPCError
	}

	return nil
}
