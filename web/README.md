# Bot Metrics in a web browser

The plugin's panel as a small web page outside Orca, with the same numbers (Claude Code, Codex, omp and Cursor CLI runs): the same `panel/index.html`,
answered by the same worker code (`src/`). It runs on the machine that has the transcripts. Needs Node 22.18
or newer; nothing to install or build.

It is off until you start it. It starts again after a reboot only if you install it as a service (below).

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
| `--name` | none | A DNS name the page may be opened by, besides the address; repeat it for more. |
| `--port` | `4319` | |
| `--state` | `~/.local/state/bot-metrics-web` | This server's own cache. |
| `--storage` | the marketplace plugin's `storage.json` under `~/.config/orca/plugins-data` | Where the weekly budget and notes are read from. |

## Install as a permanent service

For Linux with systemd; no root needed. It runs from a clone of its own, so removing a working copy does not
break it. Set these first:

```sh
ADDR=<server-private-ip>      # the address to listen on
DEVICE=<device-private-ip>    # who may connect
NAMES="--name <short-name> --name <full-dns-name>"   # or NAMES= to use the address only
APP="$HOME/.local/share/bot-metrics-web"
ZONE=UTC                      # the time zone Orca counts days in; see Days and time zone
```

Then install:

```sh
git clone <this-repository-url> "$APP"
loginctl enable-linger        # keeps it running when you are logged out, and starts it at boot
mkdir -p ~/.config/systemd/user
printf '%s\n' '[Unit]' 'Description=Bot Metrics web view (read-only)' 'StartLimitIntervalSec=0' '' \
  '[Service]' "Environment=TZ=$ZONE" "WorkingDirectory=$APP" "ExecStart=$(command -v node) web/server.mjs --host $ADDR --allow $DEVICE $NAMES" \
  'Restart=on-failure' 'RestartSec=5' '' '[Install]' 'WantedBy=default.target' \
  > ~/.config/systemd/user/bot-metrics-web.service
systemctl --user daemon-reload
systemctl --user enable --now bot-metrics-web
```

The restarts also cover a boot where the network address is not up yet. The names must resolve to the server in
your own DNS; then open `http://<name>:4319/`. A service started with `systemd-run` under the same name has to be
stopped first.

| Task | Command |
|---|---|
| Update | `git -C ~/.local/share/bot-metrics-web pull && systemctl --user restart bot-metrics-web` |
| Stop until the next boot | `systemctl --user stop bot-metrics-web` |
| Turn off for good | `systemctl --user disable --now bot-metrics-web` |
| Log | `journalctl --user -u bot-metrics-web` |

**Add a device:** in `~/.config/systemd/user/bot-metrics-web.service`, add `--allow <device-private-ip>` to the
`ExecStart` line, then run `systemctl --user daemon-reload && systemctl --user restart bot-metrics-web`. To remove
one, delete its `--allow`.

## Days and time zone

Daily figures are counted in the time zone of the process that reads the transcripts. Orca's plugin process may
count in UTC while the server's clock is local, which moves evening runs to another day and changes the totals.
Set `TZ` to match (`TZ=UTC node web/server.mjs`, or `Environment=TZ=UTC` in the service). Days are cached, so
after changing it delete the `cache-v*.json` files in the `--state` folder and restart.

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
