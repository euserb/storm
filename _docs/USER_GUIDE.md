# Storm User Guide

Storm is a web interface for the [Deluge](https://deluge-torrent.org/) BitTorrent client. It works in a desktop browser, and it is built to be comfortable on a phone.

This guide covers setup, then every part of the interface.

- [1. Setup](#1-setup)
- [2. The main screen](#2-the-main-screen)
- [3. Adding torrents](#3-adding-torrents)
- [4. Finding torrents: search, sort and filter](#4-finding-torrents-search-sort-and-filter)
- [5. The torrent card](#5-the-torrent-card)
- [6. Labels](#6-labels)
- [7. Choosing which files to download](#7-choosing-which-files-to-download)
- [8. Moving a torrent's data](#8-moving-a-torrents-data)
- [9. Pausing, resuming and removing](#9-pausing-resuming-and-removing)
- [9a. Torrent details and options](#9a-torrent-details-and-options)
- [10. The status bar](#10-the-status-bar)
- [11. Using Storm on a phone](#11-using-storm-on-a-phone)
- [11a. The home-screen app](#11a-the-home-screen-app)
- [11b. Settings](#11b-settings)
- [11c. Notifications and the app icon badge](#11c-notifications-and-the-app-icon-badge)
- [12. Troubleshooting](#12-troubleshooting)

---

## 1. Setup

### What you need

- A running Deluge daemon (`deluged`). Deluge 2 is recommended; some features need it (see the table below).
- A Deluge account for Storm, in Deluge's `auth` file.
- Remote connections allowed in Deluge's `core.conf`:

  ```
  "allow_remote": true
  ```

### Running Storm with Docker Compose

```yaml
services:
  storm:
    image: ghcr.io/relvacode/storm
    environment:
      - DELUGE_RPC_HOSTNAME=deluge
      - DELUGE_RPC_USERNAME=storm
      - DELUGE_RPC_PASSWORD=storm
      - DELUGE_RPC_VERSION=v2
    ports:
      - 8221:8221
    restart: unless-stopped
```

To run a locally built copy instead, replace `image:` with `build: { context: path/to/storm }` and an image name such as `storm:local`. After changing the source, rebuild with:

```
docker compose up -d --build storm
```

Without `--build`, Compose keeps using the old image, even with `--force-recreate`.

Open `http://<host>:8221` in a browser.

### Settings

| Environment variable | Default | Description |
|---|---|---|
| `DELUGE_RPC_HOSTNAME` | (required) | Host name or IP of the Deluge daemon |
| `DELUGE_RPC_PORT` | `58846` | Deluge daemon port |
| `DELUGE_RPC_USERNAME` | | Account from Deluge's `auth` file |
| `DELUGE_RPC_PASSWORD` | | Password of that account |
| `DELUGE_RPC_VERSION` | `v1` | `v1` for Deluge 1.3, `v2` for Deluge 2.x |
| `STORM_API_KEY` | (off) | Password required to use Storm. See [Password protection](#password-protection) |
| `STORM_BASE_PATH` | `/` | Serve Storm under a sub-path, for example `/storm` behind a reverse proxy |
| `LISTEN_ADDR` | `:8221` | Address and port Storm listens on |
| `POOL_MAX_CONNECTIONS` | `5` | Maximum connections from Storm to Deluge |
| `POOL_IDLE_TIME` | `30s` | Close unused Deluge connections after this time |
| `TLS_CERT_FILE` | (off) | PEM certificate chain. With `TLS_KEY_FILE`, Storm also serves HTTPS. See [HTTPS](#https) |
| `TLS_KEY_FILE` | (off) | PEM private key for `TLS_CERT_FILE` |
| `TLS_LISTEN_ADDR` | `:443` | Address and port for HTTPS. Plain HTTP stays on `LISTEN_ADDR` |
| `STORM_DATA_DIR` | (off) | Folder for push subscriptions and generated push keys. Needed for [notifications](#11c-notifications-and-the-app-icon-badge) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | (generated) | Your own push keys instead of generated ones. Set both or neither |
| `VAPID_SUBJECT` | `https://github.com/relvacode/storm` | Contact URL or `mailto:` address sent to push services |
| `STORM_SHORTCUT_LINK` | (off) | Shared iCloud link of the Add to Storm shortcut, offered in Settings. See [Publishing the shortcut link](#publishing-the-shortcut-link) |

### HTTPS

Notifications, the app icon badge and opening without a connection only work when Storm is reached over HTTPS. HTTPS is optional. With a certificate you already have (for example from Let's Encrypt), Storm serves HTTPS on port 443 in addition to plain HTTP on port 8221, so both addresses keep working.

```yaml
services:
  storm:
    # ...
    environment:
      - TLS_CERT_FILE=/certs/fullchain.pem
      - TLS_KEY_FILE=/certs/privkey.pem
      - STORM_DATA_DIR=/data
    volumes:
      - /path/to/certs:/certs:ro
      - storm-data:/data
    ports:
      - 8221:8221 # plain HTTP
      - 443:443   # HTTPS
volumes:
  storm-data:
```

- The certificate file may contain the full chain, including intermediate certificates.
- The certificate must be valid for the name you open Storm with, so open it by that name (for example `https://storm.example.com`), not by IP address. On port 443 the address needs no port number.
- When the certificate is renewed, Storm picks up the new files within about a minute, without a restart.
- To use another port, set `TLS_LISTEN_ADDR`, for example `:8443`, and add it to the address (`https://storm.example.com:8443`).
- To serve HTTPS only, set `LISTEN_ADDR` to an empty value.
- A reverse proxy that terminates HTTPS in front of Storm works too; then leave `TLS_CERT_FILE` and `TLS_KEY_FILE` unset.

### Deluge version differences

| Feature | Deluge 1.3 (`v1`) | Deluge 2 (`v2`) |
|---|---|---|
| Add, pause, resume, remove, labels | Yes | Yes |
| Move download location | Yes | Yes |
| File priorities | No | Yes |

With Deluge 2, each Deluge account only sees its own torrents. If other tools add torrents (the Deluge Web UI, Sonarr, Radarr and so on), have them all use the same Deluge account as Storm, or Storm won't show those torrents.

### Password protection

By default, anyone who can reach Storm can control Deluge. To require a password, set `STORM_API_KEY`.

The first time you open Storm, it asks for the key. After a correct key, your browser keeps it in a cookie for one year, so you aren't asked again on that device. Clearing the browser's cookies for the site logs you out.

If Storm is reachable from the internet, put it behind HTTPS, for example with a reverse proxy and a Let's Encrypt certificate.

### Label plugin

Storm uses Deluge's **Label** plugin. If the plugin is off, Storm shows "The Deluge plugin Label must be enabled to continue" when it starts. Click **Enable** and Storm turns it on in Deluge.

---

## 2. The main screen

<p align="center"><img src="example-torrent-view-desktop.png" alt="Torrent list on desktop" width="720"/></p>

From top to bottom:

1. **Toolbar**: add torrents, pause or remove everything shown, search, sort and filter.
2. **Torrent list**: one card per torrent.
3. **Status bar**: totals for the whole Deluge session.

The list refreshes every 2 seconds while the Storm tab is in the foreground. It stops refreshing when you switch to another tab or app, and catches up as soon as you come back.

If Storm loses its connection to the server, a **not connected** banner appears. It changes to **connected** when the connection comes back.

---

## 3. Adding torrents

<p align="center">
  <img src="example-add-torrent-menu.jpg" alt="Add torrent menu" height="420"/>
</p>

Click the **+** button in the toolbar and choose one of:

- **Magnet**: paste a `magnet:` link.
- **URL**: paste a link to a `.torrent` file. Deluge downloads the file itself, so the link must be reachable from the Deluge server.
- **File**: upload a `.torrent` file from your device.

The add dialog fills the screen on a phone. **Download Location** and **Add Paused** are shown straight away; the other options are under **More options**. The **Add** button stays at the bottom of the screen, so you never need to scroll to it, and **Cancel** is at the top left. If Deluge refuses the torrent (for example, because it's already in the list), the error is shown above the Add button.

### Shortcut: paste into the search box

Paste a magnet link or an `http(s)://` link into the search box. The button on the left of the box changes to a magnet or link icon. Click it to open the add dialog with the link already filled in.

### Adding from an iPhone with a Shortcut

Safari on the iPhone can't open magnet links in Storm when you tap them. A Shortcut adds **Add to Storm** to the share menu instead. Sharing a magnet link to it opens Storm with the Add Magnet dialog already filled in. From there it works as if you had pasted the link yourself: pick a folder, open **More options** if you want, then tap **Add**.

#### Create the shortcut (once)

1. Open the **Shortcuts** app, tap **+**, and rename the new shortcut **Add to Storm**.
2. Open the shortcut's details (**ⓘ**, or the menu next to its name) and turn on **Show in Share Sheet**.
3. The first action now reads *Receive … input from Share Sheet*. Tap the input types and keep only **URLs** and **Text**. Under *If there's no input*, choose **Get Clipboard**.
4. Add the action **URL Encode**. It should read *Encode **Shortcut Input***.
5. Add the action **Text**. Type your Storm address followed by `/?magnet=`, for example `https://storm.example.com/?magnet=`. Directly after it, with no space, insert the variable **URL Encoded Text**.
6. Add the action **Open URLs**. It should read *Open **Text***.
7. Tap **Done**.

If Storm runs under a base path (`STORM_BASE_PATH`), include it, for example `https://example.com/storm/?magnet=`.

#### Use it

1. In Safari, long-press a magnet link and tap **Share…**.
2. Choose **Add to Storm**. The first time, it may be at the end of the row of actions; use **Edit Actions** to make it a favourite.
3. Storm opens with the magnet link filled in. Check the options and tap **Add**.

If **Add to Storm** isn't offered for a link, long-press it, tap **Copy**, then run **Add to Storm** from the Shortcuts app or a widget. With nothing shared, it uses the copied link.

Notes:

- Storm opens in your default browser even if you added it to the home screen. iOS doesn't let links open home-screen web apps.
- When Storm uses HTTPS, the address in the shortcut must start with `https://`.
- If the server operator has [published the shortcut](#publishing-the-shortcut-link), you can skip building it: open **Settings** in Storm, copy the Storm address, tap **Install the Add to Storm shortcut**, and paste the address when iOS asks for it.
- Any page or tool can use the same address: `http://<storm>/?magnet=<URL-encoded magnet link>`. Reloading the page afterwards doesn't open the dialog again.

### Torrent options

**Download Location** and **Add Paused** are at the top of each add dialog; their starting values can be set in [Settings](#11b-settings). Everything else is in the collapsed **More options** section. Leave it closed to use Deluge's defaults.

| Option | Meaning |
|---|---|
| Max Download Speed / Max Upload Speed | Speed limit for this torrent in KB/s. `-1` means no limit |
| Add Paused | Add the torrent without starting it |
| Max Connections | Maximum peer connections for this torrent |
| Max Upload Slots | Maximum peers uploaded to at the same time |
| Prioritise First and Last Pieces | Download the start and end of each file first. Useful for previewing video |
| Pre-Allocate Storage | Reserve the full disk space when the torrent is added |
| Stop At Ratio / Stop Ratio | Stop seeding once the upload/download ratio reaches this value |
| Remove At Ratio | Remove the torrent once it reaches this ratio |
| Download Location | Folder to download into, as seen by Deluge |
| Move Completed / Moved Completed Path | Move the data to another folder when the download finishes |

All paths are paths on the **Deluge** machine or container, not on your device. With Docker, use the path inside the Deluge container, for example `/downloads/movies`. Leave **Download Location** empty to use Deluge's default folder.

**Download Location** and **Moved Completed Path** suggest folders as you type. See [Folder suggestions](#folder-suggestions).

### Folder suggestions

<p align="center">
  <img src="details-options-folders.jpg" alt="Folder suggestions in the Options tab" height="420"/>
</p>

Wherever Storm asks for a folder (adding a torrent, or [moving](#8-moving-a-torrents-data) one), it suggests folders you already use:

- every folder your current torrents are stored in, with the most used first
- folders you entered recently in Storm on this device, even if no torrent is stored there yet

Type part of a name, such as `ser` for `/downloads/Series`, to narrow the list. Tap **▾** to see every suggestion. Folders whose name starts with what you typed are listed first. You can always ignore the suggestions and type any other path.

Recent folders are saved in the browser, so each device and browser has its own list. Clearing the site's data removes them; folders used by torrents come back on their own.

---

## 4. Finding torrents: search, sort and filter

<p align="center">
  <img src="example-filter-state.jpg" alt="Filter by state" height="420"/>
</p>

### Search

Type in the search box to show only matching torrents. Storm matches the text against:

- the torrent name
- the state (for example `seeding`)
- the download location
- the tracker host
- the label

Search ignores upper and lower case. Click **×** to clear it.

### Sort

Choose a sort field: **State**, **Added**, **Progress**, **ETA**, **Name**, **Size**, **Ratio** or **Seeding** time. The button next to it switches between ascending and descending.

### Filter by state

Choose **All**, **Active**, **Queued**, **Downloading**, **Seeding**, **Paused** or **Error**. On a phone, the filter icon shows a small marker while a state filter is applied, so you can tell the list is filtered.

Search and the state filter can be combined. The toolbar's pause and remove buttons act only on the torrents currently shown (see [section 9](#9-pausing-resuming-and-removing)).

---

## 5. The torrent card

<p align="center">
  <img src="torrent-card.jpg" alt="A torrent card on a phone" height="420"/>
</p>

Each card shows:

| Part | Meaning |
|---|---|
| Name | Torrent name |
| State | Downloading, Seeding, Paused, Queued, Checking, Moving, Error and so on |
| Label | The torrent's label, or *no label*. Tap it to change it (see [section 6](#6-labels)) |
| Clock icon | Estimated time left. **∞** means unknown |
| Disk icon | Total size of the torrent |
| Progress bar | How much is downloaded |
| ↓ / ↑ | Current download and upload speed |
| Leaf icon | Time spent seeding |
| % icon | Share ratio (uploaded ÷ downloaded) |
| Folder icon | Where the data is stored, as seen by Deluge. Long paths are shortened; hover to see the full path |

Buttons on the right of the card (on a phone, in a row along the bottom of the card):

| Button | Action |
|---|---|
| List icon (**Files**) | Show the files and set what to download. See [section 7](#7-choosing-which-files-to-download) |
| Folder icon (**Move**) | Move the data to another folder. See [section 8](#8-moving-a-torrents-data) |
| Pause / Play | Pause or resume this torrent |
| Bin (**Remove**) | Remove this torrent. See [section 9](#9-pausing-resuming-and-removing) |

Hover over a button or value on desktop to see its name.

Tap anywhere else on the card to open its [details](#9a-torrent-details-and-options).

---

## 6. Labels

Labels group torrents, for example `movies` or `linux-isos`. Many tools, such as Sonarr and Radarr, set labels themselves.

Tap the label on a card (or *no label*) to open **Edit Label**:

- Start typing. Matching existing labels are listed. Choose **Use *name*** to apply one.
- If nothing matches, choose **Create and use a new label named *name***.
- Choose **Clear the current label** to remove the label from the torrent.
- The bin icon next to an existing label deletes that label from Deluge.

Labels are always lower case. You can find all torrents with a label by typing it in the search box.

---

## 7. Choosing which files to download

*Requires Deluge 2.*

<p align="center">
  <img src="details-files.jpg" alt="File list with priorities" height="420"/>
</p>

Tap the **Files** (list) button on a card. The dialog lists every file in the torrent, sorted by path. Each row shows:

- the file name, with its folder underneath in grey. Tap a long name to show it in full.
- the file size
- how much of the file is downloaded
- the file's priority

### Priorities

The options are the same as in Deluge 2:

| Priority | Icon | Effect |
|---|---|---|
| **Skip** | ⃠ | The file is not downloaded. The row is dimmed and the name crossed out |
| **Low** | ↓ | Downloaded after Normal and High files |
| **Normal** | – | The default |
| **High** | ↑ | Downloaded before other files |

To change one file, pick a new priority in its dropdown. The change appears immediately and is saved in Deluge. While it's saving, that dropdown is disabled. If Deluge rejects the change, the old priority comes back and the error is shown above the list.

### Changing many files at once

1. Tick the box at the start of each file you want, or tick the box in the header to select all.
2. The header shows how many files are selected, with a **Set priority** dropdown.
3. Choose a priority. All selected files change in one step, and the selection is cleared.

If the change fails, the files keep their old priorities and stay selected, so you can try again. The **×** button clears the selection without changing anything. On a phone, the header stays at the top of the dialog while you scroll, so you don't have to scroll back up.

Typical uses:

- **Download only some episodes of a season**: select all, set **Skip**, then set the episodes you want to **Normal**.
- **Watch the first episode sooner**: set it to **High**.

Notes:

- Changing priorities never deletes data. A file switched to Skip after it was partly downloaded keeps what is already on disk.
- BitTorrent downloads in pieces, and a piece can span the end of one file and the start of the next. If a skipped file shares a piece with a wanted file, a small part of the skipped file is still downloaded. Deluge 2 keeps that data in a hidden `.parts` file instead of creating the skipped file.
- Magnet links have no file list until Deluge has fetched the torrent's metadata from peers. Until then, the dialog says the list is not available yet.
- The list refreshes every 2 seconds while the dialog is open. If loading fails, click **Retry**.

---

## 8. Moving a torrent's data

Tap the **Move** (folder) button on a card.

1. The dialog shows the torrent name and its current download location.
2. Pick the new folder from the [suggestions](#folder-suggestions) (tap **▾** to see them all), or type it. Paths are as seen by Deluge: if Deluge's container maps your downloads share to `/downloads`, use `/downloads/movies`, not the path on your NAS or computer. The torrent's current folder is left out of the suggestions.
3. Click **Move**. The button stays disabled while the field is empty or still contains the current folder.

Deluge moves the existing files and creates the destination folder if it doesn't exist. The card shows **Moving** while the files are copied, then returns to its previous state. The torrent continues downloading or seeding from the new location.

Things to know:

- **Large torrents take time.** Moving between disks or shares copies every byte. Moving within the same disk is usually quick.
- **Errors show on the card.** Deluge doesn't report a failed move to Storm straight away. If the move fails (no permission, disk full, invalid path), the card switches to the **Error** state. Check Deluge's log for details.
- **A folder may be left behind.** Deluge moves the torrent's own files, but it can't remove a folder that still holds anything else. Hidden files are a common cause: a Mac's Finder creates `.DS_Store` files in folders you browse over a network share, and Windows creates `Thumbs.db` or `desktop.ini`. A folder that is open in a file browser during the move can also stay behind. Once the card no longer shows Moving, check the old folder (for example with `ls -la`) and delete it if it only holds such files.

To change where new torrents download by default, change the download folder in Deluge's own preferences. Storm only changes individual torrents.

---

## 9. Pausing, resuming and removing

### One torrent

- **Pause / Play** on the card pauses or resumes that torrent.
- **Remove** (bin) on the card opens two choices:
  - **Remove**: remove the torrent from Deluge and keep the downloaded files.
  - **Remove With Data**: remove the torrent **and delete its files**. This can't be undone.

### Everything shown

The pause and bin buttons in the toolbar act on **every torrent currently shown**. Use search or the state filter first to choose which torrents they affect.

- The toolbar's pause button pauses every shown torrent that isn't already paused. When all shown torrents are paused, it becomes a play button and resumes them.
- **Remove Displayed** offers the same two choices as above, for all shown torrents. Check your search and filter before choosing **Remove With Data**.

---

## 9a. Torrent details and options

Tap a torrent card (anywhere except its buttons and label) to open its details. On a phone the details fill the screen; close them with **‹ Close** at the top left (or, in the home-screen app, by swiping right from the left edge). They refresh every 2 seconds.

The top bar has a **Pause / Resume** button and a **⋯** menu with **Remove** and **Remove with data** (as in [section 9](#9-pausing-resuming-and-removing)). Under it are the name, state, label (tap it to change it) and progress.

<p align="center">
  <img src="details-overview.jpg" alt="Torrent details, Overview tab" height="420"/>
  <img src="details-tracker.jpg" alt="Tracker tab with Reannounce now" height="420"/>
</p>

The tabs are in a bar at the bottom of the details:

- **Overview**: speeds, time left, ratio, seeds and peers (connected and total), availability, pieces, active and seeding time, when it was added and completed, location and hash.
- **Options**: change the torrent's settings (see below).
- **Files**: the same file list and priorities as the **Files** button ([section 7](#7-choosing-which-files-to-download)).
- **Tracker**: tracker host, its last status message, time to the next announce, and whether the torrent is private. **Reannounce now** asks the trackers for new peers straight away, which helps when a torrent is stuck with no peers.
- **Peers**: every connected peer with its country flag, client, address, speeds and how much of the torrent it has. Seeds are marked *seed*. Fastest peers are listed first.

### Changing options after adding

The **Options** tab shows the options you can choose when adding a torrent, with the torrent's current values:

- **Download Location**, with [folder suggestions](#folder-suggestions). Changing it moves the existing data, the same as **Move** ([section 8](#8-moving-a-torrents-data)).
- Max Download Speed and Max Upload Speed (KB/s), Max Connections and Max Upload Slots. `-1` means unlimited.
- Prioritise First and Last Pieces.
- Stop At Ratio and Stop Ratio, and Remove At Ratio to remove the torrent instead of stopping it.
- Move Completed and Moved Completed Path.

Tap **Save** to apply. **Save** and **Undo** stay at the bottom of the tab while you scroll. Only the values you changed are sent to Deluge, and Save stays disabled until something changes. **Undo** puts back the saved values. *Add Paused* and *Pre-Allocate Storage* only apply when adding. Editing options requires Deluge 2.

---

## 10. The status bar

The bar at the bottom shows the whole Deluge session:

| Icon | Meaning |
|---|---|
| People | Connected peers / DHT nodes |
| ↓ / ↑ arrows | Total current download and upload speed |
| Download / upload icons | Data downloaded and uploaded since Deluge started |
| Disk | Free space in Deluge's default download folder |

---

## 11. Using Storm on a phone

Storm adjusts to small screens:

- The toolbar's add, pause and remove buttons move into a **☰** menu, and sort and state filter move under the **filter** icon.
- Dialogs fill the screen width, and their buttons are stacked and full width.
- In the Files dialog, each file takes several short lines instead of one wide row. Nothing needs side-scrolling.
- Buttons and dropdowns are large enough to tap easily.

### Add Storm to the home screen

Storm can run like an app, without the browser's address bar:

- **iPhone / iPad (Safari)**: tap **Share**, then **Add to Home Screen**.
- **Android (Chrome)**: open the **⋮** menu, then **Add to Home screen** or **Install app**.

---

## 11a. The home-screen app

When Storm is opened from its home-screen icon (see [Add Storm to the home screen](#add-storm-to-the-home-screen)), it behaves like an app. In a browser it stays as described in the rest of this guide.

- **Tab bar**: Add, Pause/Resume, Remove, Sort and Settings sit in a bar at the bottom of the screen, within reach of your thumb, instead of behind the ☰ and filter menus. Pause/Resume and Remove act on the torrents currently shown, like the toolbar buttons. Sort is highlighted while a state filter is active. The session status line sits just above the bar.
- **Under the status bar**: the toolbar extends under the clock and battery.
- **Pull to refresh**: at the top of the list, pull down and let go to refresh straight away.
- **Swipe back**: in the torrent details or Settings, swipe right from the left edge of the screen to close them.

## 11b. Settings

Open **Settings** from the tab bar, or from the gear button in the toolbar in a browser. Settings are saved on each device separately.

- **Display**
  - **Refresh every**: how often the list refreshes (1 to 30 seconds; default 2). Refreshing pauses while Storm is in the background and catches up when you come back.
  - **App icon badge**: see [Notifications and the app icon badge](#11c-notifications-and-the-app-icon-badge).
- **Add torrent**
  - **Default download folder**: pre-filled when adding a torrent, with [folder suggestions](#folder-suggestions). Leave it empty to use Deluge's default.
  - **Add paused**: the starting value of *Add Paused* in the add dialogs.
  - **Add to Storm shortcut** (iPhone and iPad, when the server offers it): copy the Storm address and install the shortcut.
- **Notifications**: see the next section.
- **Maintenance**
  - **Clear recent folders**: forgets the folders you typed. Folders used by torrents are still suggested.
  - **Forget API key** (when `STORM_API_KEY` is set): Storm asks for the key again.
  - **Reload Storm**: deletes the app files saved on the device and loads them again.
- **About**: the Storm version and how Storm is running.

Storm also remembers the sort order and state filter you choose, on each device.

## 11c. Notifications and the app icon badge

Storm can notify you when a download finishes, and optionally when one starts. On iPhone and iPad this needs:

- iOS or iPadOS 16.4 or later,
- Storm [served over HTTPS](#https),
- Storm opened from its home-screen icon,
- a data directory set on the server (`STORM_DATA_DIR`).

Settings explains which of these is missing.

To turn notifications on:

1. Open **Settings → Notifications** and turn on **Download finished**.
2. Allow notifications when iOS asks.
3. Tap **Send test notification** to check that they arrive.

Turn on **Download started** to also be told when a torrent is added. It is off by default.

Notifications are sent by the Storm server, which watches Deluge itself. They arrive for every torrent, however it was added: from the home-screen app, a browser, the Add to Storm shortcut, or another program that uses Deluge. Each device chooses on its own whether it gets notifications. Torrents that are already in Deluge when Storm starts don't trigger notifications.

**App icon badge**: the icon shows the number of active downloads. It needs notifications to be allowed. iOS only lets the badge change when a notification arrives or while Storm is open, so while Storm is closed the badge catches up with the next notification. Turn it off under **Settings → Display**.

If you turn notifications off in the iOS Settings app, turn them back on there under **Notifications → Storm**.

### Publishing the shortcut link

For server operators: you can publish the Add to Storm shortcut once, so users can install it from Settings instead of building it.

1. On an iPhone, build the shortcut as in [Create the shortcut](#create-the-shortcut-once).
2. Add an import question for the Storm address in the **Text** action, for example "What is your Storm address?", so each user enters their own address when they add the shortcut. Where this option sits depends on the iOS version; look for **Setup** or **Import Questions** in the shortcut's details. Replace your own address with a placeholder such as `https://storm.example.com` before sharing.
3. Tap **Share → Copy iCloud Link**.
4. Set the link in `STORM_SHORTCUT_LINK` and restart Storm.

Users then see **Install the Add to Storm shortcut** in Settings, next to their own Storm address to paste in the import question.

---

## 12. Troubleshooting

| Problem | What to check |
|---|---|
| **not connected** banner | Is the Storm container running? Can it reach `DELUGE_RPC_HOSTNAME:DELUGE_RPC_PORT`? Are the username and password in Deluge's `auth` file? Is `allow_remote` set to `true` in `core.conf`? |
| Some torrents are missing | With Deluge 2, torrents added by a different Deluge account aren't visible. Use the same account everywhere. Also check that search and the state filter are cleared |
| Asked for the API key every time | The browser isn't keeping cookies for the site, for example in private browsing mode |
| "File priorities require Deluge 2" | Set `DELUGE_RPC_VERSION=v2`. This only works if your Deluge is actually version 2 |
| Torrent shows Error after a move | Deluge couldn't write to the new folder. Check the path exists inside the Deluge container, the permissions (`PUID`/`PGID` on linuxserver images) and free space |
| No changes after updating Storm | Rebuild the image (`docker compose up -d --build storm`), then reload the page with a hard refresh (Cmd+Shift+R or Ctrl+Shift+R) |
| "The Deluge plugin Label must be enabled" | Click **Enable**. If it fails, enable the Label plugin in Deluge's own preferences |
| Notifications switch is greyed out | Read the note above it in Settings: Storm needs HTTPS, the home-screen app (on iOS 16.4 or later) and `STORM_DATA_DIR` on the server |
| No notifications after turning them on | Use **Send test notification**. Check **Notifications → Storm** in the iOS Settings app and that Focus modes allow Storm |
| Old version after updating Storm | Open **Settings → Reload Storm** |
