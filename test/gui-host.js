// A stand-in for the desktop app's plugin host: resolves @opencode/plugin and @opencode/ui to mocks and records
// what the GUI registers and calls. The real engine renders; here nodes are plain { type, props, children } objects.
import { register } from "node:module"

const mocks = {
  "@opencode/plugin": "export default { defineWindow: (setup) => setup }",
  "@opencode/ui": `
    const withChildren = ["box", "row", "col", "collapsible"]
    export default new Proxy({}, { get: (_, type) =>
      type === "text" ? (content, props = {}) => ({ type, props: { ...props, text: String(content) }, children: [] })
      : (props = {}, children = []) => ({ type, props, children: withChildren.includes(type) ? children.filter(Boolean) : [] }) })`,
}
const urls = Object.fromEntries(Object.entries(mocks).map(([name, code]) => [name, `data:text/javascript,${encodeURIComponent(code)}`]))
register(`data:text/javascript,${encodeURIComponent(`
  const urls = ${JSON.stringify(urls)}
  export const resolve = (name, context, next) => (urls[name] ? { url: urls[name], shortCircuit: true } : next(name, context))
`)}`)

export const { default: setup } = await import("../src/interfaces/gui/init.js")

const signal = () => {
  const handlers = []
  let version = 0
  return { Connect: (fn) => handlers.push(fn), Fire: (...args) => (version++, handlers.forEach((fn) => fn(...args))), Version: () => version }
}

function editor(text = "") {
  const Changed = signal()
  let caret = text.length
  return {
    Text: () => text,
    SetText: (value) => ((text = value), (caret = value.length), Changed.Fire(value)),
    Version: Changed.Version,
    SelectionUtf16: () => ({ start: caret, stop: caret }),
    SetSelectionUtf16: (_, at) => ((caret = at), true),
    Focus() {},
    Changed,
  }
}

const flatten = (node) => (node ? [node, ...node.children.flatMap(flatten)] : [])

/** Start the GUI against `rpc` (method -> handler). `pick` answers menus, `confirm` answers confirmations. */
export function start({ rpc, session = { id: "ses_current", directory: "/repo/current" } }) {
  const calls = []
  const added = { command: {}, panel: {}, dialog: {}, titlebar: {} }
  const events = {}
  const host = { calls, added, session, dialog: undefined, pick: undefined, confirm: true }
  const disposing = signal()
  const focus = signal()
  const connected = signal()

  // Short delays (debounced requests) run at once; the refresh loop waits for tick().
  globalThis.task = { delay: (seconds, fn) => (seconds < 1 ? void queueMicrotask(fn) : void (host.next = { seconds, fn })) }

  const services = {
    Dialog: {
      Open: (id) => (host.dialog = id),
      Close: () => (host.dialog = undefined),
      IsOpen: (id) => host.dialog === id,
      ConfirmAsync: async (spec) => (calls.push(["confirm", spec.title]), host.confirm),
    },
    Layout: { OpenPanel: (id) => calls.push(["panel", id]) },
    Menu: { OpenAsync: async (spec) => ((host.menu = spec), host.pick) },
    Notifications: { Notify: (spec) => calls.push(["notification", spec]) },
    Server: {
      RpcAsync: async (id, method, input, options) => {
        calls.push(["rpc", id, method, input, options])
        try {
          return { ok: true, status: 200, json: { output: (await rpc[method]?.(input)) ?? {} } }
        } catch (error) {
          return { ok: false, status: 500, error: error.message }
        }
      },
      OnEvent: (name) => (events[name] ??= signal()),
      Connected: connected,
    },
    Sessions: { Routed: () => host.session },
    Tabs: { Open: (spec) => calls.push(["tab", spec]) },
    Theme: { Current: () => ({ id: "test" }), IsDark: () => true },
    Toast: { Success: (title) => calls.push(["toast", title]), Error: (title, text) => calls.push(["toast-error", text]), Show: (spec) => calls.push(["toast-show", spec]) },
  }
  setup({
    GetService: (name) => services[name],
    CreateSignal: signal,
    CreateEditor: editor,
    FocusChanged: focus,
    Disposing: disposing,
    AddCommand: (spec) => (added.command[spec.id] = spec),
    AddPanel: (spec) => (added.panel[spec.id] = spec),
    AddDialog: (spec) => (added.dialog[spec.id] = spec),
    AddTitlebarItem: (spec) => (added.titlebar[spec.id] = spec),
  })

  const view = { Memo: (_key, _version, build) => build() }
  const nodes = () => flatten(host.dialog ? added.dialog[host.dialog].render(view, {}) : added.panel.schedules.render(view, {}))
  const find = (key) => {
    const node = nodes().find((n) => n.props.key === key)
    if (!node) throw new Error(`nothing drawn with key "${key}"`)
    return node
  }
  return Object.assign(host, {
    find,
    has: (key) => nodes().some((n) => n.props.key === key),
    text: () => nodes().flatMap(({ props }) => [props.text, props.title, props.description]).filter(Boolean).join("\n"),
    settle: () => new Promise((resolve) => setTimeout(resolve, 10)),
    async press(key) {
      find(key).props.onPress({ kind: "press" })
      await host.settle()
    },
    async change(key, event) {
      find(key).props.onChange({ kind: "change", ...event })
      await host.settle()
    },
    type: (key, text) => find(key).props.editor.SetText(text),
    rpcCalls: (method) => calls.filter((c) => c[0] === "rpc" && c[2] === method).map((c) => c[3]),
    emit: async (name, data) => (events[`rpc.opencode-scheduler.${name}`].Fire({ type: name, data }), host.settle()),
    tick: async () => (host.next.fn(), host.settle()),
    focus: (value) => focus.Fire(value),
  })
}
