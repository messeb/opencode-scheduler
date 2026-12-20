// The dialog for the scheduler's global settings.
import ui from "@opencode/ui"
import { dialogFrame, labelled, problem, select } from "./parts.js"

const DIALOG = "settings"

/** @typedef {import("./model.js").Settings} Settings */

/**
 * @param {WindowContext} ctx
 * @param {{ api: ReturnType<typeof import("./api.js").createApi>, changed: ScriptSignal<any[]>, saved: () => void, closed: () => void }} env
 */
export function createSettingsDialog(ctx, { api, changed, saved, closed }) {
  const Dialog = ctx.GetService("Dialog")
  const terminal = ctx.CreateEditor("")
  const attachServer = ctx.CreateEditor("")
  let form = { open: "click", target: "app", catchUp: true, notifier: "" }
  let saving = false
  /** @type {string | undefined} */
  let failure

  /** @param {Partial<typeof form>} patch */
  const choose = (patch) => {
    Object.assign(form, patch)
    changed.Fire()
  }

  /** @param {Settings | undefined} current */
  function open(current) {
    form = { open: current?.open ?? "click", target: current?.target ?? "app", catchUp: current?.catchUp ?? true, notifier: current?.notifier ?? "" }
    terminal.SetText(current?.terminal ?? "auto")
    attachServer.SetText(current?.attachServer ?? "")
    saving = false
    failure = undefined
    Dialog.Open(DIALOG)
    changed.Fire()
  }

  function close() {
    Dialog.Close()
    closed()
  }

  async function save() {
    if (saving) return
    saving = true
    failure = undefined
    changed.Fire()
    try {
      await api.call("saveSettings", { settings: { ...form, terminal: terminal.Text().trim(), attachServer: attachServer.Text().trim() } })
      close()
      saved()
    } catch (/** @type {any} */ error) {
      failure = String(error?.message ?? error)
    }
    saving = false
    changed.Fire()
  }

  const render = () =>
    dialogFrame(
      DIALOG,
      { title: "Scheduler settings" },
      [
        labelled("Open sessions in", [select("target", "Open sessions in", form.target, [["app", "OpenCode app"], ["terminal", "Terminal"]], (target) => choose({ target }), { w: "full" })]),
        labelled("Terminal", [ui.field({ key: "terminal", editor: terminal, label: "Terminal", w: "full", size: "large" })], "auto, Ghostty, iTerm, Terminal, WezTerm, kitty, Alacritty, or a command with {cmd}"),
        labelled("When the agent asks a question", [
          select("open", "When the agent asks a question", form.open, [["click", "Notify, click to open the session"], ["auto", "Open the session at once"], ["never", "Notify only"]], (value) => choose({ open: value }), { w: "full" }),
        ]),
        labelled("Notifications", [
          // "app" stands for the empty setting: a select needs a value to show.
          select("notifier", "Notifications", form.notifier || "app", [["app", "From the OpenCode app (system banner as fallback)"], ["osascript", "macOS banner + dialog"], ["none", "Off"]], (value) => choose({ notifier: value === "app" ? "" : value }), { w: "full" }),
        ]),
        labelled("Attach to server", [ui.field({ key: "attach", editor: attachServer, label: "Attach to server", placeholder: "http://127.0.0.1:4096", w: "full", size: "large" })], "empty = opencode's background service"),
        ui.row({ w: "full", gap: 8, align: "center" }, [
          ui.switch({ key: "catch-up", checked: form.catchUp, label: "Run a missed schedule once after downtime", onChange: (event) => choose({ catchUp: Boolean(event.checked) }) }),
          ui.text("Run a missed schedule once after downtime", { size: 13, color: "text-base", wrap: true, shrink: true, minW: 0 }),
        ]),
      ],
      [
        failure ? problem(failure, { grow: 1, shrink: true, minW: 0 }) : ui.spacer(),
        ui.button({ key: "cancel", text: "Cancel", variant: "ghost", onPress: close }),
        ui.button({ key: "save", text: "Save", variant: "contrast", loading: saving, onPress: () => void save() }),
      ],
      false,
    )

  ctx.AddDialog({
    id: DIALOG,
    title: "Scheduler settings",
    render: (view) => view.Memo(DIALOG, `${changed.Version()}:${terminal.Version()}:${attachServer.Version()}`, render),
    onDismiss: closed,
  })

  return { open }
}
