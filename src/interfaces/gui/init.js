// Desktop app GUI (opencode `./gui-experimental`, see plugin.toml): the Schedules panel, its dialogs, the
// titlebar pill and the app's own notifications. The app runs these files as they are; there is no build.
import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import { createApi, SERVER } from "./api.js"
import { createEditorDialog } from "./editor.js"
import { activeRuns } from "./model.js"
import { overview } from "./overview.js"
import { createSettingsDialog } from "./settings.js"

const PANEL = "schedules"
const OVERVIEW = "overview"
const ICON = "outline-rotate-clockwise"
const REFRESH_SECONDS = 15
const RETRY_SECONDS = 3
const OPEN_REQUEST_MAX_AGE = 60_000
const TOAST_SECONDS = 15

/**
 * @typedef {import("./model.js").Job} Job
 * @typedef {{ id: string, title: string, subtitle?: string, message?: string, sessionID: string }} Notice
 */

export default plugin.defineWindow((ctx) => {
  const Dialog = ctx.GetService("Dialog")
  const Layout = ctx.GetService("Layout")
  const Menu = ctx.GetService("Menu")
  const Notifications = ctx.GetService("Notifications")
  const Server = ctx.GetService("Server")
  const Sessions = ctx.GetService("Sessions")
  const Tabs = ctx.GetService("Tabs")
  const Theme = ctx.GetService("Theme")
  const Toast = ctx.GetService("Toast")

  const api = createApi(Server)
  const changed = ctx.CreateSignal()
  /** @type {import("./model.js").Snapshot | undefined} */
  let data
  /** @type {string | undefined} */
  let error
  /** @type {string | undefined} */
  let busy

  const message = (/** @type {any} */ e) => String(e?.message ?? e)

  async function refresh() {
    try {
      data = await api.call("status")
      error = undefined
      openRequested(data?.openRequest)
    } catch (e) {
      error = message(e)
    }
    changed.Fire()
  }

  /** @param {string | null | undefined} sessionID */
  function openSession(sessionID) {
    if (!sessionID) return
    if (Dialog.IsOpen(OVERVIEW)) Dialog.Close()
    Tabs.Open({ server: SERVER, sessionId: sessionID, focus: true })
  }

  // A notification click asks the server to open a session here: the "open" event while the app runs,
  // or the last request (if recent) when the click just launched the app.
  let openedAt = ""
  /** @param {import("./model.js").OpenRequest | null | undefined} request */
  function openRequested(request) {
    if (!request || request.at <= openedAt || Date.now() - Date.parse(request.at) > OPEN_REQUEST_MAX_AGE) return
    openedAt = request.at
    openSession(request.sessionID)
  }

  /** @type {boolean | undefined} */
  let focused
  ctx.FocusChanged.Connect((value) => {
    focused = value
  })

  // The server's notifications, posted from the app so a click lands here. Claim first: with several windows
  // only one shows it; without a claim the server falls back to the system banner.
  /** @param {Notice | undefined} notice */
  async function notify(notice) {
    if (!notice?.id) return
    const claim = await api.call("claimNotification", { id: notice.id }).catch(() => undefined)
    if (!claim?.ok) return
    const body = [notice.subtitle, notice.message].filter((line) => line?.trim()).join("\n")
    // The app shows a system notification only while its window is not in front; in front, a toast says it.
    Notifications.Notify({ id: notice.id, title: notice.title, body, sessionId: notice.sessionID, server: SERVER, sound: true, onClick: () => openSession(notice.sessionID) })
    if (focused === false) return
    Toast.Show({ title: notice.title, description: body, icon: ICON, duration: TOAST_SECONDS, actions: [{ label: "Open session", run: () => openSession(notice.sessionID) }] })
  }

  /** @param {string} key @param {string} method @param {object} [input] */
  async function act(key, method, input) {
    busy = key
    changed.Fire()
    try {
      await api.call(method, input)
    } catch (e) {
      Toast.Error("Scheduler", message(e))
    }
    busy = undefined
    await refresh()
  }

  // Opening a dialog closes the plugin's other one, so a dialog opened from the overview dialog returns to it.
  let fromOverview = false
  const leaveOverview = () => {
    fromOverview = Dialog.IsOpen(OVERVIEW)
  }
  const closed = () => {
    if (fromOverview) Dialog.Open(OVERVIEW)
    fromOverview = false
  }
  const saved = () => void refresh()
  const editor = createEditorDialog(ctx, {
    api, changed, saved, closed,
    defaults: () => ({ directory: Sessions.Routed()?.directory ?? data?.jobs[0]?.directory ?? "", open: data?.settings?.open ?? "click" }),
  })
  const settings = createSettingsDialog(ctx, { api, changed, saved, closed })

  /** @param {Job} [job] */
  function edit(job, copy = false) {
    leaveOverview()
    editor.open(job, copy)
  }

  /** @param {Job} job */
  async function remove(job) {
    if (await Dialog.ConfirmAsync({ title: `Delete "${job.id}"?`, body: "The schedule is removed. Its sessions are kept.", confirmLabel: "Delete", destructive: true })) await act(`delete:${job.id}`, "deleteJob", { id: job.id })
  }

  /** @param {Job} job @param {string} anchorKey */
  async function more(job, anchorKey) {
    const picked = await Menu.OpenAsync({
      anchorKey,
      label: `More actions for ${job.id}`,
      items: [
        { id: "duplicate", title: "Duplicate", icon: "copy" },
        { id: "last", title: "Open last session", icon: "arrow-up-right", enabled: Boolean(job.lastSessionID) },
        { kind: "separator" },
        { id: "delete", title: "Delete…", icon: "trash", danger: true },
      ],
    })
    if (picked === "duplicate") edit(job, true)
    else if (picked === "last") openSession(job.lastSessionID)
    else if (picked === "delete") await remove(job)
  }

  const content = () =>
    overview({
      data, error, busy, openSession,
      create: () => edit(),
      settings: () => {
        leaveOverview()
        settings.open(data?.settings)
      },
      refresh: () => void refresh(),
      run: (job) => void act(`run:${job.id}`, "run", { id: job.id }),
      edit: (job) => edit(job),
      more: (job, anchorKey) => void more(job, anchorKey),
      toggle: (job, enabled) => void act(`toggle:${job.id}`, "setEnabled", { id: job.id, enabled }),
      terminal: (run) => void act(`term:${run.sessionID}`, "openTerminal", { sessionID: run.sessionID, directory: run.directory }),
      stop: (run) => void act(`stop:${run.sessionID}`, "stopRun", { sessionID: run.sessionID }),
      clear: () => void act("clear", "clearHistory"),
    })
  const version = () => `${changed.Version()}:${Theme.Current().id}:${Theme.IsDark()}`

  ctx.AddPanel({
    id: PANEL,
    title: "Schedules",
    description: "Scheduled skills and prompts, active and finished runs",
    icon: ICON,
    width: 420,
    mobile: { title: "Schedules", order: 60, kind: "menu", icon: ICON },
    render: (view) => view.Memo(PANEL, version(), () => ui.col({ key: "schedules-scroll", w: "full", h: "full", fill: "bg-base", scrollY: true }, [content()])),
  })
  // Panels belong to a session; without one (Home) the overview opens as a dialog.
  ctx.AddDialog({
    id: OVERVIEW,
    title: "Schedules",
    size: "large",
    render: (view) =>
      view.Memo(OVERVIEW, version(), () =>
        ui.col({ w: "full", h: "full" }, [ui.dialogHeader({ title: "Schedules" }), ui.col({ key: "overview-scroll", w: "full", grow: 1, shrink: true, minH: 0, scrollY: true }, [content()])]),
      ),
  })

  function openOverview() {
    if (Sessions.Routed()) Layout.OpenPanel(PANEL)
    else Dialog.Open(OVERVIEW)
  }

  ctx.AddCommand({ id: "open", title: "Schedules: show overview", group: "Scheduler", keywords: "cron jobs scheduled runs", run: openOverview })
  ctx.AddCommand({ id: "new", title: "Schedules: new schedule", group: "Scheduler", keywords: "cron job create", run: () => edit() })
  ctx.AddTitlebarItem({
    id: PANEL,
    show: () => {
      const { waiting, running } = activeRuns(data)
      if (waiting.length) return { label: `${waiting.length} waiting`, title: "Scheduled runs", icon: "notifications", pressed: true }
      return { label: running.length ? `${running.length} running` : "Schedules", title: "Scheduled runs", icon: ICON }
    },
    run: openOverview,
  })

  api.on("changed", () => void refresh())
  api.on("open", openRequested)
  api.on("notify", (notice) => void notify(notice))
  Server.Connected.Connect((up) => {
    if (up) void refresh()
  })

  let stopped = false
  ctx.Disposing.Connect(() => {
    stopped = true
  })
  // Keeps relative times current, and catches up should an event get lost. A server that just started loads
  // the plugin on the first call and answers "RPC is unavailable" until then, so errors are retried sooner.
  const poll = async () => {
    if (stopped) return
    await refresh()
    task.delay(error ? RETRY_SECONDS : REFRESH_SECONDS, poll)
  }
  void poll()
})
