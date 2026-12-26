# Bot Metrics in a web browser

The plugin's panel as a small web page outside Orca, with the same numbers: the same `panel/index.html`,
answered by the same worker code (`src/`). It runs on the machine that has the transcripts. Needs Node 22.18
or newer; nothing to install or build.

It is off until you start it, and it does not start again after a reboot.

## Start and stop

From the repo folder. For this machine only (`http://127.0.0.1:4319/`):

```sh
node web/server.mjs          # Ctrl-C stops it
```

From another device over your private network or VPN, give the server's own private address and the
device (or range) that may connect:

```sh
node web/server.mjs --host <server-private-ip> --allow <device-private-ip>
# then open http://<server-private-ip>:4319/ on that device
```

To keep it running after you close the terminal (Linux with systemd):

```sh
systemd-run --user --collect --unit=bot-metrics-web --working-directory="$PWD" "$(command -v node)" web/server.mjs --host <server-private-ip> --allow <device-private-ip>
systemctl --user stop bot-metrics-web      # stop
journalctl --user -u bot-metrics-web       # log
```

A user service can stop when you log out unless lingering is on (`loginctl enable-linger`).

| Option | Default | |
|---|---|---|
| `--host` | `127.0.0.1` | The one address to listen on. Only private addresses are accepted, never `0.0.0.0`. |
| `--allow` | none | An address or CIDR range that may connect; repeat it for more. Required unless `--host` is loopback. |
| `--port` | `4319` | |
| `--state` | `~/.local/state/bot-metrics-web` | This server's own cache. |
| `--storage` | the marketplace plugin's `storage.json` under `~/.config/orca/plugins-data` | Where the weekly budget and notes are read from. |

## Who can see it

- A connection from an address that is not allowed is closed without an answer.
- There is no password and no TLS: anyone who can use an allowed address, including any user on the server
  itself, can read the page. Do not put it behind a port forward, public tunnel or reverse proxy: the server
  would see the proxy's address, not the visitor's.
- The page shows what the panel shows, including run titles, bot, project and branch names.

## Read-only

The browser can ask only for `metrics.get`, `session.get`, `canvas.get` and `board.get`. Setting the budget,
adding or removing notes, opening Bot Factory and the Artifacts view are left out; do those in Orca. The server
reads the plugin's budget and notes but writes only in its own `--state` folder, so the installed plugin and its
cache are not touched.

The first scan after the first start reads 30 days of transcripts and can take a few minutes; the page fills in
as it goes. The first screen follows the browser's language.

## Test

```sh
node --test web/server.test.mjs
```
