# Spotify Buddy

An SDK4 community plugin for OpenPets v5. It shows Spotify playback status,
provides playback controls and displays lyrics on request. Automatic track
announcements and synced lyric recitation are separate opt-ins, both off by
default. Music measurements are not mapped to pet emotions or coding reactions.

## Setup

1. Create a Spotify application and copy its client ID.
2. Configure the app's redirect URI for the OpenPets host OAuth flow.
3. Install or load this plugin, enter **Spotify Client ID**, and use its
   connection command to authorize.
4. Use the pet-menu controls to inspect playback, control it or request lyrics.

OpenPets owns OAuth and encrypted token storage. The plugin calls the declared
Spotify endpoints directly; no local bridge or ngrok tunnel is required.
Playback control availability depends on the Spotify account and active device.
Lyrics are fetched from LRCLIB when requested or explicitly enabled.

## Settings

- **Poll interval:** 2–300 seconds.
- **Announce track changes:** off by default.
- **Automatically recite synced lyrics:** off by default.
- **Announcement template:** supports `{title}` and `{artist}`.
- **Lyric advance time:** adjusts lyric presentation timing.

Settings and saved track state remain global to the plugin. OpenPets' optional
presenter setting controls the companion used for new output, not Spotify data.

## Development

Load this folder through `OPENPETS_DEV_PLUGIN_PATHS` or Control Center's local
plugin loader. Test with `node test.js` and validate with the v5 OpenPets CLI.
The SDK npm dependency is major 5; the manifest protocol is SDK4.

Local migration does not publish this version.
