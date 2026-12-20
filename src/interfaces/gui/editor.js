// The dialog that creates, edits and duplicates a schedule.
import ui from "@opencode/ui"
import { DAYS, describeRule, draftProblem, EVERY_DAY, fromDraft, HOURS, insertToken, MINUTES, PRESETS, previewText, references, rulesToCron, scheduleOf, slug, toDraft, validName, WEEKDAYS } from "./model.js"
import { dialogFrame, labelled, problem, select } from "./parts.js"

const DIALOG = "editor"
const PREVIEW_DELAY = 0.25
const CATALOG_DELAY = 0.3
const PICK_TIMEOUT = 300 // the folder dialog waits for the user

/**
 * @typedef {import("./model.js").Job} Job
 * @typedef {import("./model.js").Rule} Rule
 * @typedef {import("./model.js").Texts} Texts
 * @typedef {{ id: string, description?: string, mode?: string }} Entry
 */

/**
 * changed  the window's redraw signal; saved()  runs after a write; closed()  runs when the dialog goes away;
 * defaults()  the directory for a new schedule and the global "On a question" setting
 * @param {WindowContext} ctx
 * @param {{ api: ReturnType<typeof import("./api.js").createApi>, changed: ScriptSignal<any[]>, saved: () => void, closed: () => void, defaults: () => { directory: string, open: string } }} env
 */
export function createEditorDialog(ctx, { api, changed, saved, closed, defaults }) {
  const Dialog = ctx.GetService("Dialog")
  const Menu = ctx.GetService("Menu")
  const Toast = ctx.GetService("Toast")
  const redraw = () => changed.Fire()

  // The host owns a field's text, so the fields live as long as the window; open() fills them.
  const fields = {
    id: ctx.CreateEditor(""),
    directory: ctx.CreateEditor(""),
    schedule: ctx.CreateEditor(""),
    prompt: ctx.CreateEditor(""),
    command: ctx.CreateEditor(""),
    model: ctx.CreateEditor(""),
    timeout: ctx.CreateEditor(""),
  }
  const names = /** @type {(keyof Texts)[]} */ (Object.keys(fields))
  const texts = () => /** @type {Texts} */ (Object.fromEntries(names.map((name) => [name, fields[name].Text()])))

  const blank = () => ({
    editing: /** @type {string | undefined} */ (undefined),
    choices: toDraft(undefined, "").choices,
    advanced: false,
    suggested: "",
    saving: false,
    picking: false,
    confirmDelete: false,
    problem: /** @type {string | undefined} */ (undefined),
    preview: /** @type {import("./model.js").Preview | undefined} */ (undefined),
    skills: /** @type {Entry[]} */ ([]),
    agents: /** @type {Entry[]} */ ([]),
  })
  let state = blank()

  /** Runs the latest request only, after a pause. @param {number} seconds @param {(current: () => boolean) => Promise<void>} run */
  const debounced = (seconds, run) => {
    let generation = 0
    return () => {
      const mine = ++generation
      const owner = state
      const current = () => mine === generation && owner === state
      task.delay(seconds, () => (current() ? run(current) : undefined))
    }
  }
  const loadPreview = debounced(PREVIEW_DELAY, async (current) => {
    /** @type {import("./model.js").Preview} */
    let preview
    try {
      preview = await api.call("preview", { schedule: scheduleOf(texts(), state.choices) })
    } catch (error) {
      preview = { ok: false, error: message(error) }
    }
    if (!current()) return
    state.preview = preview
    redraw()
  })
  const loadCatalog = debounced(CATALOG_DELAY, async (current) => {
    const input = { directory: fields.directory.Text().trim() }
    const [skills, agents] = await Promise.all([
      api.call("skills", input).then((result) => result.skills ?? [], () => []),
      api.call("agents", input).then((result) => result.agents ?? [], () => []),
    ])
    if (!current()) return
    Object.assign(state, { skills, agents })
    redraw()
  })
  fields.schedule.Changed.Connect(loadPreview)
  fields.directory.Changed.Connect(loadCatalog)

  const message = (/** @type {any} */ error) => String(error?.message ?? error)

  /** @param {Partial<typeof state.choices>} patch */
  function choose(patch) {
    Object.assign(state.choices, patch)
    if ("rules" in patch || "mode" in patch) {
      // Custom mode starts from the cron text of the weekly rules.
      if (state.choices.rules.some((rule) => rule.days.length) && ("rules" in patch || patch.mode === "custom")) fields.schedule.SetText(rulesToCron(state.choices.rules))
      loadPreview()
    }
    redraw()
  }
  /** @param {number} index @param {Partial<Rule>} patch */
  const updateRule = (index, patch) => choose({ rules: state.choices.rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)) })

  function close() {
    state = blank()
    Dialog.Close()
    closed()
  }

  /** Create (no job), edit, or duplicate (copy) a schedule. @param {Job} [job] */
  function open(job, copy = false) {
    const draft = toDraft(job, defaults().directory)
    if (copy) draft.texts.id += "-copy"
    state = {
      ...blank(),
      editing: job && !copy ? job.id : undefined,
      choices: draft.choices,
      advanced: Boolean(job?.command || job?.model || job?.timeout || job?.session === "reuse" || job?.permissions === "auto" || job?.open),
    }
    for (const name of names) fields[name].SetText(draft.texts[name])
    loadPreview()
    loadCatalog()
    Dialog.Open(DIALOG)
    redraw()
  }

  /** @param {() => Promise<string>} work  resolves to the success message */
  async function submit(work) {
    const owner = state
    Object.assign(owner, { saving: true, problem: undefined })
    redraw()
    try {
      const done = await work()
      Toast.Success(done)
      if (owner === state) close()
      saved()
    } catch (error) {
      Object.assign(owner, { saving: false, problem: message(error) })
      redraw()
    }
  }

  function save() {
    if (state.saving) return
    const values = texts()
    const found = draftProblem(values, state.choices, state.preview)
    if (found) {
      state.problem = found
      redraw()
      return
    }
    const job = fromDraft(values, state.choices)
    const previousId = state.editing
    void submit(async () => {
      await api.call("saveJob", { job, ...(previousId ? { previousId } : {}) })
      return previousId ? `Saved "${job.id}"` : `Scheduled "${job.id}"`
    })
  }

  function remove() {
    const id = state.editing
    if (!id) return
    if (!state.confirmDelete) {
      state.confirmDelete = true
      redraw()
      return
    }
    void submit(async () => {
      await api.call("deleteJob", { id })
      return `Deleted "${id}"`
    })
  }

  async function chooseFolder() {
    const owner = state
    owner.picking = true
    redraw()
    try {
      const picked = (await api.call("pickDirectory", { start: fields.directory.Text().trim() }, PICK_TIMEOUT)).path
      if (picked && owner === state) {
        fields.directory.SetText(picked)
        loadCatalog()
      }
    } catch (error) {
      owner.problem = message(error)
    }
    owner.picking = false
    redraw()
  }

  /** @param {string} token */
  function insert(token) {
    const result = insertToken(fields.prompt.Text(), fields.prompt.SelectionUtf16().stop, token)
    fields.prompt.SetText(result.text)
    fields.prompt.SetSelectionUtf16(result.caret, result.caret)
    fields.prompt.Focus()
    // A skill names a schedule that has no name of the user's own.
    const id = fields.id.Text().trim()
    if (token.startsWith("@skill:") && (!id || id === state.suggested)) {
      state.suggested = slug(token.slice("@skill:".length))
      fields.id.SetText(state.suggested)
    }
    redraw()
  }

  /** @param {"skill" | "agent"} kind @param {Entry[]} entries @param {string} anchorKey */
  async function pickToken(kind, entries, anchorKey) {
    const owner = state
    const items = entries.map((entry) => ({ id: entry.id, title: entry.mode === "subagent" ? `${entry.id} (subagent)` : entry.id }))
    const picked = await Menu.OpenAsync({ anchorKey, label: `Add ${kind}`, minWidth: 200, items: items.length ? items : [{ title: `No ${kind}s found for this directory`, enabled: false }] })
    if (picked && owner === state) insert(`@${kind}:${picked}`)
  }

  /** A multiline field takes no control size: the host rejects "large" there. @param {keyof Texts} name @param {string} label @param {Partial<UiFieldProps>} [extra] */
  const field = (name, label, extra = {}) => ui.field({ key: `field-${name}`, editor: fields[name], label, w: "full", ...(extra.multiline ? {} : { size: "large" }), ...extra })

  /** @param {Rule} rule @param {number} index */
  function ruleRow(rule, index) {
    const key = `rule-${index}`
    const minutes = MINUTES.includes(rule.minute) ? MINUTES : [...MINUTES, rule.minute].sort()
    const pairs = (/** @type {string[]} */ list) => list.map((item) => /** @type {[string, string]} */ ([item, item]))
    return ui.row({ key, w: "full", gap: 8, px: 10, py: 8, wrap: true, align: "center", radius: 8, border: "border-weak", role: "group", label: describeRule(rule) }, [
      ui.row({ gap: 3 }, DAYS.map(([day, name]) => {
        const on = rule.days.includes(day)
        return ui.button({
          key: `${key}-${name}`, text: name, size: "small", variant: on ? "contrast" : "outline", pressed: on,
          onPress: () => updateRule(index, { days: on ? rule.days.filter((d) => d !== day) : [...rule.days, day] }),
        })
      })),
      ui.row({ gap: 4, align: "center" }, [
        select(`${key}-hour`, "Hour", rule.hour, pairs(HOURS), (hour) => updateRule(index, { hour }), { w: 64 }),
        ui.text(":", { color: "text-weak" }),
        select(`${key}-minute`, "Minute", rule.minute, pairs(minutes), (minute) => updateRule(index, { minute }), { w: 64 }),
      ]),
      ui.button({ key: `${key}-weekdays`, text: "Mon–Fri", size: "small", variant: "ghost", onPress: () => updateRule(index, { days: [...WEEKDAYS] }) }),
      ui.button({ key: `${key}-daily`, text: "Daily", size: "small", variant: "ghost", onPress: () => updateRule(index, { days: [...EVERY_DAY] }) }),
      state.choices.rules.length > 1 &&
        ui.iconButton({ key: `${key}-remove`, icon: "close", size: "small", label: `Remove ${describeRule(rule)}`, onPress: () => choose({ rules: state.choices.rules.filter((_, i) => i !== index) }) }),
    ])
  }

  const weekly = () => [
    ui.col({ w: "full", gap: 6 }, state.choices.rules.map(ruleRow)),
    ui.row({ w: "full", gap: 8, align: "center" }, [
      ui.button({ key: "add-time", text: "Add time", size: "small", variant: "ghost", icon: "plus", onPress: () => choose({ rules: [...state.choices.rules, { days: [...WEEKDAYS], hour: "13", minute: "00" }] }) }),
      ui.text(rulesToCron(state.choices.rules) || "–", { key: "cron", size: 12, mono: true, color: "text-weak", truncate: true, shrink: true, minW: 0 }),
    ]),
  ]
  const custom = () => [
    field("schedule", "Schedule", { mono: true, placeholder: "0 9 * * 1-5; every 30m; at 2027-01-04 09:00; continuous 5m", invalid: state.preview?.ok === false }),
    ui.row({ w: "full", gap: 6, wrap: true }, PRESETS.map(([label, spec]) =>
      ui.button({
        key: `preset-${spec}`, text: label, size: "small", variant: "outline", pressed: fields.schedule.Text() === spec,
        onPress: () => {
          fields.schedule.SetText(spec)
          loadPreview()
          redraw()
        },
      }),
    )),
  ]

  /** @type {[keyof import("./model.js").Notify, string][]} */
  const NOTIFY = [["question", "it asks a question"], ["permission", "it needs a permission"], ["done", "a run finishes"], ["error", "a run fails"]]
  const pair = (/** @type {UiNode[]} */ children) => ui.row({ w: "full", gap: 12, align: "start" }, children)
  const half = { grow: 1, shrink: true, minW: 0, w: /** @type {const} */ ("50%") }

  function advanced() {
    const { choices } = state
    return ui.col({ w: "full", gap: 14, pt: 10 }, [
      pair([
        labelled("Slash command", [field("command", "Slash command", { placeholder: "release-notes" })], "instead of a skill", half),
        labelled("Timeout", [field("timeout", "Timeout", { placeholder: "2h" })], "waiting for you doesn't count", half),
      ]),
      pair([
        labelled("Model", [field("model", "Model", { placeholder: "provider/model" })], undefined, half),
        labelled("Session", [select("session", "Session", choices.session, [["new", "New session per run"], ["reuse", "Reuse one session"]], (session) => choose({ session }), { w: "full" })], undefined, half),
      ]),
      pair([
        labelled("Permissions", [select("permissions", "Permissions", choices.permissions, [["ask", "Ask me"], ["auto", "Approve automatically"]], (permissions) => choose({ permissions }), { w: "full" })], undefined, half),
        labelled(
          "On a question",
          // "default" stands for "no setting of its own": a select needs a value to show.
          [select("open", "On a question", choices.open || "default", [["default", `Default (${defaults().open})`], ["click", "Notify, click to open"], ["auto", "Open the session at once"], ["never", "Notify only"]], (value) => choose({ open: value === "default" ? "" : value }), { w: "full" })],
          undefined,
          half,
        ),
      ]),
      choices.permissions === "auto" &&
        ui.text("Approves every permission the run asks for, including shell commands. Use it only for trusted skills and directories.", { size: 12, color: "status-warning", wrap: true }),
      labelled("Notify me when", NOTIFY.map(([key, text]) =>
        ui.checkbox({ key: `notify-${key}`, text, checked: choices.notify[key], onChange: (event) => choose({ notify: { ...choices.notify, [key]: Boolean(event.checked) } }) }),
      )),
    ])
  }

  function render() {
    const { choices, editing, preview } = state
    const { id, directory, prompt } = texts()
    const used = references(prompt)
    return dialogFrame(
      DIALOG,
      { title: editing ? `Edit ${editing}` : "New schedule", description: "Runs on a schedule without you. When the agent asks a question you get a notification." },
      [
        pair([
          labelled("Name", [field("id", "Name", { placeholder: "nightly-triage", invalid: Boolean(id) && !validName(id.trim()) })], "letters, digits, . _ -", half),
          labelled("Enabled", [
            ui.row({ gap: 8, align: "center", h: 32 }, [
              ui.switch({ key: "enabled", checked: choices.enabled, label: "Enabled", onChange: (event) => choose({ enabled: Boolean(event.checked) }) }),
              ui.text(choices.enabled ? "Runs on schedule" : "Paused", { size: 13, color: "text-base" }),
            ]),
          ], undefined, half),
        ]),
        labelled("Project directory", [
          ui.row({ w: "full", gap: 6, align: "center" }, [
            field("directory", "Project directory", { placeholder: "/Users/me/src/app", grow: 1, shrink: true, minW: 0, invalid: Boolean(directory.trim()) && !directory.trim().startsWith("/") }),
            ui.button({ key: "choose", text: "Choose…", icon: "folder", shrink: false, loading: state.picking, onPress: () => void chooseFolder() }),
          ]),
        ], "absolute path; the session runs here"),
        labelled("Schedule", [
          ui.segmented({ key: "mode", label: "Schedule type", showLabels: true, value: choices.mode, items: [{ id: "weekly", label: "Weekdays & times" }, { id: "custom", label: "Custom" }], onChange: (event) => choose({ mode: event.value ?? "weekly" }) }),
          ...(choices.mode === "weekly" ? weekly() : custom()),
          ui.text(previewText(preview), { key: "preview", size: 12, color: preview?.ok === false ? "status-danger" : "text-weak", wrap: true }),
        ]),
        labelled("Instructions", [
          field("prompt", "Instructions", { multiline: true, minH: 84, maxH: 220, placeholder: "Use @skill:triage on new issues and open a PR per fix." }),
          ui.row({ w: "full", gap: 6 }, [
            ui.button({ key: "add-skill", text: "Add skill", size: "small", icon: "plus", menuTrigger: true, onPress: () => void pickToken("skill", state.skills, "add-skill") }),
            ui.button({ key: "add-agent", text: "Add agent", size: "small", icon: "plus", menuTrigger: true, onPress: () => void pickToken("agent", state.agents, "add-agent") }),
          ]),
        ], used.length ? `uses ${used.join(" · ")}` : "what the agent should do; add skills and agents with the buttons (with a slash command these are its arguments)"),
        ui.collapsible({ key: "advanced", title: "Advanced", open: state.advanced, arrow: "start", size: "small", onToggle: (event) => {
          state.advanced = Boolean(event.open)
          redraw()
        } }, [advanced()]),
      ],
      [
        Boolean(editing) && ui.button({ key: "delete", text: state.confirmDelete ? "Really delete?" : "Delete", variant: "danger", icon: "trash", disabled: state.saving, onPress: remove }),
        state.problem ? problem(state.problem, { grow: 1, shrink: true, minW: 0 }) : ui.spacer(),
        ui.button({ key: "cancel", text: "Cancel", variant: "ghost", onPress: close }),
        ui.button({ key: "save", text: editing ? "Save" : "Create schedule", variant: "contrast", loading: state.saving, onPress: save }),
      ],
      true,
    )
  }

  ctx.AddDialog({
    id: DIALOG,
    title: "Schedule",
    size: "large",
    render: (view) => view.Memo(DIALOG, [changed.Version(), ...names.map((name) => fields[name].Version())].join(":"), render),
    onDismiss: () => {
      state = blank()
      closed()
    },
  })

  return { open }
}
