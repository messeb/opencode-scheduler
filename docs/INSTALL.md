# Install

[README](../README.md) · [Install](INSTALL.md) · [Usage](USAGE.md) · [Configuration](CONFIGURATION.md) · [Architecture](ARCHITECTURE.md) · [Development](DEVELOPMENT.md)

Requires opencode **2.x** (tested with 2.6.6): its v2 plugin API and background service. The Schedules tab needs the OpenCode desktop app **2.6 or newer**.

| Desktop app | Plugin version |
|---|---|
| 2.6 and newer (native app) | 1.1.0 and newer |
| older (Electron app) | 1.0.0 |

With the wrong pair the scheduler still runs, but the app shows no Schedules tab. Update the plugin with `opencode plugin update`, then restart the app.

## From npm

```sh
npm install -g @messeb/opencode-scheduler
opencode-scheduler install               # adds "@messeb/opencode-scheduler" to "plugin" in ~/.config/opencode/opencode.jsonc
opencode-scheduler install --launchd     # also: a LaunchAgent that keeps the service and plugin awake (every 5 min, at login)
opencode service restart                 # load it
```

Or add it to `opencode.jsonc` yourself and skip the CLI:

```jsonc
{ "plugin": ["@messeb/opencode-scheduler"] }
```

## From the desktop app

The OpenCode app has no install field; plugins come from `plugin` in your global `opencode.json`.

1. Ask the agent in any session: *"Add the plugin `@messeb/opencode-scheduler` to my global OpenCode config."* Or use **Settings → Extensions → Manage in opencode.json** and add `"@messeb/opencode-scheduler"` (or a checkout's folder path) to `plugin`.
2. **Settings → Extensions → Plugins → Reload.** The list shows `opencode-scheduler` with its server part and desktop UI; its switch turns off only the desktop UI.
3. Restart the app if the Schedules tab doesn't show up yet.

## From a checkout

Shortcut for the steps below: `npm run setup && opencode service restart`.

```sh
git clone <this repo> opencode-scheduler && cd opencode-scheduler
npm install
npm link                                 # puts `opencode-scheduler` on your PATH
opencode-scheduler install               # adds this folder to "plugin"
opencode service restart
```

Then restart the **desktop app** once, so it picks up the GUI.

## Notifications

While the desktop app runs, notifications are posted from the app, so a click opens the session there (allow notifications for OpenCode in System Settings › Notifications). The app shows system notifications only while its window is in the background; in front, you get a toast in the app instead. Without the app, macOS falls back to `terminal-notifier` if installed (`brew install terminal-notifier`, clickable) or to a banner plus an "Open session" dialog. Don't click that plain banner: macOS attributes it to Script Editor and opens that. With `"target": "terminal"`, the first time a terminal is opened macOS asks you to let `osascript` control Terminal/iTerm, and Ghostty may ask you to allow the command. Approve these once. Linux uses `notify-send --action`.

## Uninstall

To remove it: `opencode-scheduler uninstall` (your jobs file is kept).

## Limitations

- The desktop GUI API is **experimental** in opencode (`./gui-experimental`), so it may change between releases. The plugin targets 2.6.6 (GUI contract 1.22).
- Opening a session in the app needs the desktop app with this plugin's GUI loaded. A click that launches the app opens the session if the app starts within a minute. Outside macOS the click can't bring the app forward; use `"target": "terminal"` there.
- Scheduling needs the opencode background service. `--launchd` (or a systemd timer running `opencode-scheduler wake`) restarts it after reboots.
- `permissions: "auto"` approves whatever the run asks for. Use it only for directories and skills you trust.
