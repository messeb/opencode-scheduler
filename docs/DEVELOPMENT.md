# Development

[README](../README.md) · [Install](INSTALL.md) · [Usage](USAGE.md) · [Configuration](CONFIGURATION.md) · [Architecture](ARCHITECTURE.md) · [Development](DEVELOPMENT.md)


## Checks

```sh
npm test            # domain rules, event translation, scheduler, job repository, notifier, terminal launchers, config editing, GUI
npm run typecheck   # GUI types (JSDoc) against @opencode/plugin 2.6.6
npm run check       # both, as CI runs it
```

## The desktop GUI

`src/interfaces/gui/` is a native OpenCode GUI plugin: `plugin.toml` plus plain JavaScript that the app runs directly, without a build step. `test/gui.test.js` drives it in Node with a mock host (`test/gui-host.js`). The mock doesn't check props the way the app does, so look at UI changes in the real engine too. The app can render offscreen with sample sessions, without touching the running app. Copy the GUI to `<dir>/opencode-scheduler` first:

```sh
/Applications/OpenCode.app/Contents/MacOS/OpenCode --scene session --plugin-dir <dir> --data <empty dir> --no-local-server \
  --size 1400x1000 --at 3 --snap out.png
```

Keep `version` in `plugin.toml` equal to `package.json`; a test compares them.

## Pipelines

| Trigger | Workflow | What it does |
|---|---|---|
| push to `main`, pull request | `ci.yml` | typecheck and tests on Node 20 and 22 |
| push to `release/x.y.z` | `release-candidate.yml` | the same checks, then a GitHub pre-release `x.y.z-rc.N` with the packed tarball; npm `next` if `NPM_TOKEN` is set |
| push of tag `x.y.z` | `release.yml` | the same checks, then the GitHub release `x.y.z` with the CHANGELOG section as notes; npm `latest` if `NPM_TOKEN` is set |

The checks live in the reusable `check.yml`. Each release push fails early if the version in the branch or tag name differs from `package.json`.

## Releasing

1. Branch off `main`, bump the version and date the CHANGELOG entry:

   ```sh
   git switch -c release/1.2.0 main
   npm version 1.2.0 --no-git-tag-version
   # src/interfaces/gui/plugin.toml: version = "1.2.0"
   # CHANGELOG.md: "## 1.2.0 — 2026-12-01"
   git commit -am "release: 1.2.0" && git push -u origin release/1.2.0
   ```

   Every push to the branch builds the next candidate: `1.2.0-rc.1`, `1.2.0-rc.2`, …
2. When a candidate is good, tag it and push the tag:

   ```sh
   git tag 1.2.0 && git push origin 1.2.0
   ```

3. Merge the release branch back into `main`.

To publish to npm, add an npm automation token as the repository secret `NPM_TOKEN`. Without it, releases go to GitHub only.

The code layout is described in [Architecture](ARCHITECTURE.md).
