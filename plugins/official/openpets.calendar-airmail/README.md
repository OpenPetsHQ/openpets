# Calendar Airmail

Receive upcoming Google Calendar event reminders delivered by animated airmail right to your desktop.

## Setup

1. Enable **Calendar Airmail** in **Control Center → Plugins**.
2. Right-click your pet → **Calendar Airmail** → **Connect Google Calendar** and complete sign-in.
3. Pick your favorite courier sprite in **Settings → Courier** (previewed live in Control Center).

## Pet menu commands

- **Connect Google Calendar** — sign in via OAuth to link your calendar.
- **Sync now** — check immediately for upcoming events.
- **Test delivery** — preview an airmail delivery with your chosen courier.
- **Disconnect Google Calendar** — sign out and clear the stored OAuth session.

## Permissions & privacy

- `auth`, `network` (`www.googleapis.com` / `oauth2.googleapis.com`): reads upcoming events from your Google Calendar.
- `ui:delivery`, `schedule`, `storage`, `commands`, `status`: schedules reminders and renders the courier delivery banner.
