# Changelog

## 1.1.0 — 2026-12-20

The Schedules tab works again in the OpenCode desktop app 2.6 and newer.

- The desktop app 2.6 is a new native app that no longer loads the old GUI bundles, so the Schedules tab, the titlebar pill and app notifications were gone. The GUI is rewritten for the new plugin format (`plugin.toml`), with the same features.
- **Requires the desktop app 2.6 or newer for the tab.** On older desktop apps stay on 1.0.0. The scheduler, agent tools and CLI are unchanged.
- While the app window is in front, scheduler notifications appear as a toast in the app.
- No build step: the package ships the GUI sources, and installing from a checkout needs no `build:gui`.

## 1.0.0 — 2026-11-21

First release.

- Runs skills, prompts and slash commands on cron, interval, one-shot and continuous schedules, several rules per job (`0 9 * * 1-3; 0 13 * * 1-5`).
- Runs are autonomous. Questions and permission requests send a desktop notification; a click opens the session in the OpenCode desktop app (or a terminal with `"target": "terminal"`).
- Notifications are posted from the OpenCode app while it runs, so a click lands there; the system banner is the fallback.
- Desktop **Schedules** tab: jobs, active runs, finished runs, editor with weekday/time rules, `@skill:` / `@agent:` insertion, global settings, titlebar pill.
- Agent tools `scheduler_add` / `_list` / `_remove` / `_enable` / `_run` and the `opencode-scheduler` CLI.
- CI on `main` and pull requests; release candidates from `release/x.y.z` branches, releases from `x.y.z` tags.
- One scheduler across processes (leader lock), catch-up after downtime, timeouts that exclude time spent waiting for you, run history.
