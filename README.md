
<p align="middle"><img src="frontend/src/assets/logo.svg" height="200"/></p>


> You probably have a whole [media stack](https://github.com/relvacode/mediastack) for managing your _legitimate_ media files remotely.
>
> Sometimes though, downloads can get stuck or you want to add something manually to your Torrent client. Deluge's WebUI whilst powerful is pretty much useless on mobile devices.
>
> Introducing __Storm__
>
> A slick remote interface for Deluge that fully supports mobile devices (including as a home-screen app)

&nbsp;

<p float="left" align="middle">
<img src="_docs/torrent-card.jpg" height="450"/>
<img src="_docs/details-overview.jpg" height="450"/>
<img src="_docs/details-files.jpg" height="450"/>
<img src="_docs/details-options-folders.jpg" height="450"/>
</p>

See the [User Guide](_docs/USER_GUIDE.md) for a walkthrough of every feature.

#### What this fork adds

This is a fork of [relvacode/storm](https://github.com/relvacode/storm). On top of upstream it adds:

- **Move** a torrent's data to another folder after it was added (Deluge moves the files).
- **File priorities** per file or for many files at once, with the Deluge 2 options Skip, Low, Normal and High.
- **Torrent details** (tap a card): Overview, Options, Files, Tracker and Peers tabs, plus Reannounce.
- **Edit options after adding**: speed limits, connections, ratio limits, move-on-complete and download location.
- **Folder suggestions** wherever a folder is entered, based on where your torrents are stored.
- **Open magnet links from the iPhone share sheet** with a Shortcut ([how to set it up](_docs/USER_GUIDE.md#adding-from-an-iphone-with-a-shortcut)).
- **Mobile fixes**: the download location on each card, larger touch targets, no zoom when tapping a field, and a new home-screen icon.
- **Home-screen app mode**: a bottom tab bar, pull to refresh and swipe back when opened from the home screen ([details](_docs/USER_GUIDE.md#11a-the-home-screen-app)).
- **Settings**: refresh interval, remembered sort and filter, default folder and Add Paused, maintenance actions.
- **Optional HTTPS** with your own certificate, picked up again when it is renewed.
- **Push notifications** when a download finishes (and optionally starts), plus an app icon badge with the number of active downloads. They are sent by the Storm server, which watches Deluge, so they work however a torrent was added.

On iOS, a web app cannot be a share target or open magnet links directly, so the Add to Storm shortcut remains the way to send magnet links to Storm.

File priorities and editing options need Deluge 2 (`DELUGE_RPC_VERSION=v2`).

#### License

Storm is MIT licensed (see `LICENSE`). The bundled copy of [go-libdeluge](https://github.com/gdm85/go-libdeluge) in `third_party/go-libdeluge` is GPL-2.0-or-later (see its `LICENSE` and `PATCHES.md`). Storm upstream already depends on this library, so binaries and Docker images are distributed under the GPL terms; the source is this repository.

#### Usage

The `ghcr.io/relvacode/storm` image is upstream Storm and does not include this fork's features. Build the image from this repository instead, for example with Docker Compose:

```yaml
services:
  storm:
    build:
      context: path/to/storm
    image: storm:local
    environment:
      - DELUGE_RPC_HOSTNAME=deluge
      - DELUGE_RPC_USERNAME=username
      - DELUGE_RPC_PASSWORD=password
      - DELUGE_RPC_VERSION=v2
    ports:
      - 8221:8221
```

After pulling new changes, rebuild with `docker compose up -d --build storm`.

The recommended way to run Storm is with a Docker image. 

You'll need a Deluge container running with a valid [auth configuration](https://dev.deluge-torrent.org/wiki/UserGuide/Authentication). 
Storm needs a way to contact the Deluge RPC daemon so it's best that you create a [Docker network](https://docs.docker.com/engine/tutorials/networkingcontainers/) and attach the Storm container to that network.

Once that's setup you'll need to configure Deluge to allow remote RPC connections:

Open up `core.conf` in your Deluge configuration folder and set

```
"allow_remote": true
```

Then you can use the following environment variables to configure Storm

| Environment | Description |
| ----------- | ----------- |
| `DELUGE_RPC_HOSTNAME` | The Deluge RPC hostname |
| `DELUGE_RPC_PORT` | The Deluge RPC port |
| `DELUGE_RPC_USERNAME` | The username from Deluge auth |
| `DELUGE_RPC_PASSWORD` | The password from Deluge auth |
| `DELUGE_RPC_VERSION` | `v1` or `v2` depending on your Deluge version |
| `STORM_API_KEY` | Enable authentication for the Storm API |
| `STORM_BASE_PATH` | Set the base URL path. Defaults to `/` |

Optional settings added by this fork. All of them are off by default, and Storm then serves plain HTTP as before.

| Flag | Environment | Default | Description |
| ---- | ----------- | ------- | ----------- |
| `--tls-cert` | `TLS_CERT_FILE` | | PEM certificate chain file. Set with `--tls-key` to also serve HTTPS |
| `--tls-key` | `TLS_KEY_FILE` | | PEM private key file |
| `--tls-listen` | `TLS_LISTEN_ADDR` | `:443` | Address for HTTPS. Plain HTTP keeps running on `LISTEN_ADDR`; set `LISTEN_ADDR` to an empty value to turn it off |
| `--data-dir` | `STORM_DATA_DIR` | | Directory for push subscriptions and generated VAPID keys. Push notifications are off without it (unless VAPID keys are set) |
| `--vapid-public-key` | `VAPID_PUBLIC_KEY` | generated | VAPID public key (base64url). Set together with the private key |
| `--vapid-private-key` | `VAPID_PRIVATE_KEY` | generated | VAPID private key (base64url) |
| `--vapid-subject` | `VAPID_SUBJECT` | `https://github.com/relvacode/storm` | Contact URL or `mailto:` address sent to push services |
| `--shortcut-link` | `STORM_SHORTCUT_LINK` | | Shared iCloud link (`https://www.icloud.com/shortcuts/<id>`) of the Add to Storm shortcut, offered in Settings on iPhone and iPad |

HTTPS and notifications, with a certificate and a volume for the data directory:

```yaml
services:
  storm:
    build:
      context: path/to/storm
    environment:
      - DELUGE_RPC_HOSTNAME=deluge
      - DELUGE_RPC_USERNAME=username
      - DELUGE_RPC_PASSWORD=password
      - DELUGE_RPC_VERSION=v2
      - TLS_CERT_FILE=/certs/fullchain.pem
      - TLS_KEY_FILE=/certs/privkey.pem
      - STORM_DATA_DIR=/data
    volumes:
      - /path/to/certs:/certs:ro
      - storm-data:/data
    ports:
      - 8221:8221 # plain HTTP, as before
      - 443:443   # HTTPS
volumes:
  storm-data:
```

HTTPS is optional and runs next to plain HTTP. Open Storm over HTTPS with the host name the certificate is issued for, for example `https://storm.example.com` (port 443 needs no port in the address). Notifications on iPhone need iOS 16.4 or later and Storm added to the home screen; see the [user guide](_docs/USER_GUIDE.md#11c-notifications-and-the-app-icon-badge).

##### Security

By default, Storm does not authenticate requests made to the API. When serving Storm over the public internet you should ensure access to your Deluge daemon is properly secured.

Storm comes with a simple built-in authentication mechanism which can be enabled with the environment variable `STORM_API_KEY` or the command-line option `--api-key`.

Set this to a reasonably secure password. Any requests made to Storm must now provide the API key in the request.

You should also seriously consider the use of HTTPS over the internet, with services like LetsEncrypt it's relatively easy to get a valid SSL certificate for free.

##### Deluge Version

Deluge has a different interface between versions 1 and 2. You must set `DELUGE_RPC_VERSION` to either `v1` or `v2` based on the version you have installed. Storm defaults to `v1`.

Note that in version 2, different RPC users are not able to see torrents created by another user [(#38)](https://github.com/relvacode/storm/issues/38). If you're using multiple Deluge clients (such as the vanilla Web UI, or Sonarr, etc) you should make sure they're all using the same Deluge RPC account to connect to Deluge.

#### Development

The application is split into two parts, the frontend Angular code and the backend Go API adapter.

The backend API is presented as an HTTP REST api which talks directly to the Deluge RPC daemon.
It also has the frontend code embedded directly into the binary so the application can be distributed as a single binary.

To start a development environment you must first install the node modules

```
cd frontend
npm install
```

Then start the Angular build server in watch mode. This will output the frontend distributable into `frontend/dist` and watch for changes.

```
cd frontend
npm run build -- --watch --configuration=development
```

In a separate terminal you can now start the main Storm binary in development mode.
In development mode, instead of serving the frontend from the binary embedded source it will instead serve directly from the filesystem.

```
go run github.com/relvacode/storm/cmd/storm --listen=127.0.0.1:8221 --dev-mode [OPTIONS...]
```