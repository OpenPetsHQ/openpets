# Usage Buddy

An SDK4 community plugin for OpenPets v5 that reports live **Claude** and
**Codex** utilization from a local monitor. Thresholds drive useful text alerts,
not pet emotions or coding animations. Startup greetings are opt-in.

Plugin id: `regis.usage-buddy`.

## How it works

Usage Buddy does not talk to any cloud API. It polls a **loopback HTTP endpoint**
served by the companion desktop app
[usage-monitor-for-claude-and-codex](https://github.com/regisbsb/usage-monitor-for-claude-and-codex),
which already computes the utilization for every quota window:

```text
GET http://127.0.0.1:45455/usage  ->  { providers: { claude: { windows: { five_hour: { utilization, resets_at }, ... } }, codex: {...} } }
```

The pet:

- **Greets**, when explicitly enabled, with an all-windows summary.
- **Alerts** — in its own playful voice — when usage is already high at enable
  (≥ 75%) and on every upward threshold crossing
  (e.g. `Claude, ai ai ai — running low mate! (91% 5h)`).
- Tracks **both providers** and retains each window's alert band across restarts.
- Shows the current summary in the Plugins-window **status line** every poll.

Because the OpenPets host caps recurring `schedule.every` timers at a 10-minute
minimum, Usage Buddy runs its own faster loop with `schedule.once`
(default 60s, minimum 15s).

### Right-click commands

- **Usage Now** — a full read-out of every usage window.
- **Usage Alert** — the current threshold reading in the pet's voice.

## Settings

| Setting | Default | Notes |
|---|---|---|
| `pollSeconds` | `60` | How often to read the endpoint. Minimum 15. |
| `port` | `45455` | Must match the companion app. Only applies to **local/dev (Load Folder) installs** — a catalog-installed package can reach only its declared host, so changing it also requires editing `network.hosts` in `openpets.plugin.json` to `127.0.0.1:<port>`. |
| `providerFilter` | `both` | `both`, `claude`, or `codex`. |
| `thresholds` | `50,75,90,100` | Comma-separated band boundaries (%). |
| `quietStatus` | `false` | Only update the status line on warning/error tones. |
| `hiddenWindows` | `nimbus_quill` | Comma-separated window names to ignore entirely (not shown, never drives mood). Clear to show all. |

## Permissions

- `pet:speak` — usage and threshold speech bubbles.
- `commands` — the two right-click commands.
- `status` — the Plugins-window status line.
- `schedule` — the polling loop.
- `network`, `network:local` — fetch the declared loopback endpoint. The exact
  host is declared under `network.hosts` (`127.0.0.1:45455`).
- `storage` — remember each window's alert band so it only warns on upward crossings.

## Files

```text
openpets.plugin.json  # Manifest: id, version, permissions, network host, settings, assets
index.js              # Plugin entry: polling loop, summary/alerts, commands
locales/en.json       # Display strings, settings labels, pet alert lines
assets/icon.svg       # Bundled catalog icon
test.js               # SDK test-harness suite
package.json          # Local test dependencies
```

## Test the plugin files

Install dependencies once:

```bash
npm install
```

Run the test suite:

```bash
npm test
```

Validate the plugin package with the OpenPets CLI:

```bash
npx -y @open-pets/cli plugin validate .
```

Use the local v5 CLI while the new npm line is unpublished. The plugin requires
`network:local` for its declared loopback endpoint.

## Run inside the OpenPets desktop app

1. Start the companion app so the endpoint is live on `127.0.0.1:45455`.
2. In OpenPets: **Tray → Plugins → Developer Mode → Load Folder**, and select
   this `openpets-plugin-usage-buddy` folder.
3. Approve the requested permissions and enable the plugin.
4. Right-click the pet for **Usage Now** or **Usage Alert**.

After editing, click **Refresh from Folder** on the local plugin card to re-read
the source. Per-tick diagnostics are written to the desktop app log
(`openpets.log`, plugin scope) as `usage-buddy greeting`/`tick`/`offline` lines.

## Submit to the OpenPets catalog

Push to a public GitHub repo and tag a release (this repo publishes `v1.0.0`),
then submit with the OpenPets issue template:
<https://github.com/alvinunreal/openpets/issues/new?template=plugin_submission.yml>

```text
Plugin name: Usage Buddy
Plugin id: regis.usage-buddy
GitHub repo URL: https://github.com/regisbsb/openpets-plugin-usage-buddy
Plugin subdirectory: .
Release tag or commit SHA: v1.0.0

Requested permissions:
- pet:speak / pet:reaction: show usage bubbles and animate by level
- commands: the "Usage Now" and "Usage Alert" right-click actions
- status: show the current usage summary in the Plugins window
- schedule: run the polling loop
- network + network:local: fetch the local usage endpoint
- storage: remember alert bands to avoid repeat warnings

Network hosts:
- 127.0.0.1:45455: the companion usage-monitor's loopback /usage endpoint

External account setup:
- None. Requires the companion app usage-monitor-for-claude-and-codex running locally.
```

## License

[MIT](LICENSE) © Regis Benedito dos Santos Bittencourt
