import assert from "node:assert/strict"
import fs from "node:fs"
import { test } from "node:test"
import { RPC_ID } from "../src/interfaces/gui/api.js"
import * as model from "../src/interfaces/gui/model.js"
import { SchedulerRpc } from "../src/interfaces/rpc/contract.js"
import { start } from "./gui-host.js"

const iso = (offset) => new Date(Date.now() + offset).toISOString()
const snapshot = () => ({
  now: iso(0),
  leader: { pid: 4242, since: iso(-3_600_000) },
  settings: { open: "click", target: "app", terminal: "auto", attachServer: "", catchUp: true, notifier: "" },
  jobs: [
    { id: "nightly-triage", schedule: "0 9 * * 1-5", enabled: true, skill: "triage", directory: "/repo/app", nextRunAt: iso(3_600_000), lastRunAt: iso(-600_000), lastStatus: "succeeded", lastError: null, runs: 7, lastSessionID: "ses_last" },
    { id: "deps", schedule: "@weekly", enabled: false, command: "update-deps", directory: "/repo/lib", nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, runs: 0 },
  ],
  active: [
    { jobId: "next-ticket", sessionID: "ses_run", runNo: 3, status: "running", reason: "manual", directory: "/repo/app", startedAt: iso(-30_000) },
    { jobId: "nightly-triage", sessionID: "ses_wait", runNo: 8, status: "waiting", reason: "schedule", directory: "/repo/app", startedAt: iso(-120_000) },
  ],
  history: [{ jobId: "nightly-triage", sessionID: "ses_old", runNo: 7, status: "succeeded", directory: "/repo/app", startedAt: iso(-900_000), finishedAt: iso(-600_000) }],
  errors: [],
})

async function gui(rpc = {}, options = {}) {
  const host = start({
    rpc: {
      status: snapshot,
      preview: ({ schedule }) => (schedule === "bogus" ? { ok: false, error: "bad schedule" } : { ok: true, next: [iso(3_600_000)] }),
      skills: () => ({ skills: [{ id: "triage" }, { id: "release" }] }),
      agents: () => ({ agents: [{ id: "build", mode: "primary" }, { id: "explore", mode: "subagent" }] }),
      pickDirectory: () => ({ path: "/picked/project" }),
      saveJob: ({ job }) => (job.id === "dup" ? { error: 'a job named "dup" already exists' } : { job }),
      claimNotification: ({ id }) => ({ ok: id !== "taken" }),
      ...rpc,
    },
    ...options,
  })
  await host.settle()
  return host
}

test("manifest: exported, same version as the package, allowed to call the server", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  const manifest = fs.readFileSync(new URL(`../${pkg.exports["./gui-experimental"]}`, import.meta.url), "utf8")
  assert.equal(manifest.match(/^version = "(.+)"$/m)?.[1], pkg.version)
  assert.match(manifest, /^capabilities = \["server-rpc"\]$/m)
  assert.equal(RPC_ID, SchedulerRpc.id)
})

test("weekday rules and cron convert both ways", () => {
  const rules = [{ days: [3, 1, 2], hour: "09", minute: "00" }, { days: [1, 2, 3, 4, 5], hour: "13", minute: "30" }]
  assert.equal(model.rulesToCron(rules), "0 9 * * 1-3; 30 13 * * 1-5")
  assert.equal(model.rulesToCron(model.cronToRules("0 9 * * 1-3; 30 13 * * 1-5")), "0 9 * * 1-3; 30 13 * * 1-5")
  assert.deepEqual(model.cronToRules("5 7 * * 7"), [{ days: [0], hour: "07", minute: "05" }])
  assert.equal(model.dowField([0, 1, 2, 3, 4, 5, 6]), "*")
  for (const spec of ["@weekly", "every 30m", "*/5 * * * *", "0 9 1 * *", "0 25 * * 1", ""]) assert.equal(model.cronToRules(spec), undefined, spec)
})

test("instruction tokens are spaced from their neighbours", () => {
  assert.deepEqual(model.insertToken("", 0, "@skill:a"), { text: "@skill:a ", caret: 9 })
  assert.deepEqual(model.insertToken("run now", 3, "@skill:a"), { text: "run @skill:a now", caret: 12 })
  assert.deepEqual(model.references("Use @skill:triage. Then @agent:build"), ["skill triage", "agent build"])
})

test("durations never show 60 minutes", () => {
  assert.equal(model.duration(new Date(0).toISOString(), new Date(7_190_000).toISOString()), "2h 0m")
  assert.equal(model.ago(new Date(90_000).toISOString(), 0), "in 2m")
})

test("the panel shows runs and jobs, waiting runs first", async () => {
  const host = await gui()
  const text = host.text()
  for (const expected of ["Scheduler running · pid 4242", "nightly-triage #8", "needs your answer", "next-ticket #3", "0 9 * * 1-5", "skill triage", "/update-deps", "paused", "nightly-triage #7", "succeeded"]) {
    assert.ok(text.includes(expected), `panel shows "${expected}"`)
  }
  assert.ok(text.indexOf("nightly-triage #8") < text.indexOf("next-ticket #3"))
  assert.equal(host.added.titlebar.schedules.show().label, "1 waiting")
})

test("run and job buttons call the server plugin", async () => {
  const host = await gui()
  await host.press("run-ses_wait-open")
  assert.deepEqual(host.calls.at(-1), ["tab", { server: "local", sessionId: "ses_wait", focus: true }])
  await host.press("job-nightly-triage-run")
  await host.change("job-deps-enabled", { checked: true })
  await host.press("run-ses_wait-terminal")
  await host.press("run-ses_wait-stop")
  await host.press("scheduler-clear")
  assert.deepEqual(host.rpcCalls("run"), [{ id: "nightly-triage" }])
  assert.deepEqual(host.rpcCalls("setEnabled"), [{ id: "deps", enabled: true }])
  assert.deepEqual(host.rpcCalls("openTerminal"), [{ sessionID: "ses_wait", directory: "/repo/app" }])
  assert.deepEqual(host.rpcCalls("stopRun"), [{ sessionID: "ses_wait" }])
  assert.equal(host.rpcCalls("clearHistory").length, 1)
  assert.ok(host.calls.filter((c) => c[0] === "rpc").every((c) => c[1] === "opencode-scheduler" && c[4].server === "local"))
})

test("failures are shown, not swallowed", async () => {
  const host = await gui({ run: () => ({ error: "already running" }) })
  await host.press("job-nightly-triage-run")
  assert.deepEqual(host.calls.find((c) => c[0] === "toast-error"), ["toast-error", "already running"])
  const offline = await gui({ status: () => { throw new Error("connection refused") } })
  assert.ok(offline.text().includes("Cannot reach the scheduler: connection refused"))
})

test("creating a schedule", async () => {
  const host = await gui()
  await host.press("scheduler-new")
  assert.equal(host.dialog, "editor")
  assert.ok(host.text().includes("next:"), "previews the next run")
  assert.equal(host.find("field-directory").props.editor.Text(), "/repo/current")
  await host.press("choose")
  assert.equal(host.find("field-directory").props.editor.Text(), "/picked/project")

  await host.press("rule-0-Th")
  await host.press("rule-0-Fr")
  await host.press("add-time")
  await host.change("rule-1-minute", { value: "30" })
  assert.equal(host.find("cron").props.text, "0 9 * * 1-3; 30 13 * * 1-5")
  await host.change("rule-1-minute", { value: "00" })

  host.pick = "triage"
  await host.press("add-skill")
  host.pick = "explore"
  await host.press("add-agent")
  assert.deepEqual(host.menu.items.map((item) => item.title), ["build", "explore (subagent)"])
  assert.equal(host.find("field-id").props.editor.Text(), "triage", "the skill suggests the name")
  assert.ok(host.text().length && host.find("field-prompt").props.editor.Text() === "@skill:triage @agent:explore ")

  await host.press("save")
  const [{ job, previousId }] = host.rpcCalls("saveJob")
  assert.equal(previousId, undefined)
  assert.deepEqual(job, {
    id: "triage", directory: "/picked/project", schedule: "0 9 * * 1-3; 0 13 * * 1-5", prompt: "@skill:triage @agent:explore ",
    command: "", model: "", timeout: "", skill: "", agent: "", session: "new", permissions: "ask", open: "", enabled: true,
  })
  assert.equal(host.dialog, undefined, "closes after saving")
})

test("invalid schedules and server errors keep the editor open", async () => {
  const host = await gui()
  await host.press("scheduler-new")
  await host.press("save")
  assert.ok(host.text().includes("Give the schedule a name."))
  host.type("field-id", "dup")
  host.type("field-prompt", "do it")
  await host.change("mode", { value: "custom" })
  assert.equal(host.find("field-schedule").props.editor.Text(), "0 9 * * 1-5", "custom starts from the weekly rules")
  host.type("field-schedule", "bogus")
  await host.settle()
  await host.press("save")
  assert.ok(host.text().includes("Schedule: bad schedule"))
  assert.equal(host.rpcCalls("saveJob").length, 0)
  await host.press("preset-@hourly")
  await host.press("save")
  assert.equal(host.rpcCalls("saveJob")[0].job.schedule, "@hourly")
  assert.ok(host.text().includes('a job named "dup" already exists'))
  assert.equal(host.dialog, "editor")
})

test("editing renames, and deleting asks first", async () => {
  const host = await gui()
  await host.press("job-nightly-triage-edit")
  assert.equal(host.find("field-prompt").props.editor.Text(), "@skill:triage", "an old skill field shows as a token")
  host.type("field-id", "morning-triage")
  await host.press("save")
  const [{ job, previousId }] = host.rpcCalls("saveJob")
  assert.deepEqual([previousId, job.id, job.schedule], ["nightly-triage", "morning-triage", "0 9 * * 1-5"])

  await host.press("job-nightly-triage-edit")
  await host.press("delete")
  assert.equal(host.rpcCalls("deleteJob").length, 0)
  await host.press("delete")
  assert.deepEqual(host.rpcCalls("deleteJob"), [{ id: "nightly-triage" }])
})

test("the card menu duplicates, opens the last session and deletes", async () => {
  const host = await gui()
  host.pick = "last"
  await host.press("job-nightly-triage-more")
  assert.equal(host.calls.at(-1)[1].sessionId, "ses_last")
  host.pick = "delete"
  host.confirm = false
  await host.press("job-nightly-triage-more")
  assert.equal(host.rpcCalls("deleteJob").length, 0)
  host.confirm = true
  await host.press("job-nightly-triage-more")
  assert.deepEqual(host.rpcCalls("deleteJob"), [{ id: "nightly-triage" }])
  host.pick = "duplicate"
  await host.press("job-nightly-triage-more")
  assert.equal(host.find("field-id").props.editor.Text(), "nightly-triage-copy")
  assert.ok(!host.has("delete"), "a duplicate is a new schedule")
})

test("settings are saved", async () => {
  const host = await gui()
  await host.press("scheduler-settings")
  host.type("terminal", "iTerm")
  await host.change("notifier", { value: "osascript" })
  await host.change("notifier", { value: "app" })
  await host.press("save")
  assert.deepEqual(host.rpcCalls("saveSettings"), [{ settings: { open: "click", target: "app", catchUp: true, notifier: "", terminal: "iTerm", attachServer: "" } }])
})

test("without a session the overview is a dialog, and the editor returns to it", async () => {
  const host = await gui({}, { session: null })
  host.added.titlebar.schedules.run()
  assert.equal(host.dialog, "overview")
  await host.press("scheduler-new")
  assert.equal(host.dialog, "editor")
  await host.press("cancel")
  assert.equal(host.dialog, "overview")

  const inSession = await gui()
  inSession.added.titlebar.schedules.run()
  assert.deepEqual(inSession.calls.at(-1), ["panel", "schedules"])
})

test("an open request opens its session once, and stale ones are ignored", async () => {
  const host = await gui()
  const tabs = () => host.calls.filter((c) => c[0] === "tab").map((c) => c[1].sessionId)
  const request = { sessionID: "ses_clicked", at: iso(0) }
  await host.emit("open", request)
  await host.emit("open", request)
  await host.emit("open", { sessionID: "ses_stale", at: iso(-120_000) })
  assert.deepEqual(tabs(), ["ses_clicked"])
})

test("a claimed notification is shown; clicking it opens the session", async () => {
  const host = await gui()
  const shown = (kind) => host.calls.filter((c) => c[0] === kind).map((c) => c[1])
  await host.emit("notify", { id: "n1", title: "Scheduler: triage", subtitle: "asks a question", message: "Which?", sessionID: "ses_q" })
  const [notification] = shown("notification")
  assert.equal(notification.body, "asks a question\nWhich?")
  notification.onClick()
  assert.equal(host.calls.at(-1)[1].sessionId, "ses_q")
  assert.equal(shown("toast-show").length, 1, "the app shows no system notification for a window in front, so a toast does")

  host.focus(false)
  await host.emit("notify", { id: "n2", title: "t", sessionID: "ses_x" })
  assert.deepEqual([shown("notification").length, shown("toast-show").length], [2, 1])
  await host.emit("notify", { id: "taken", title: "t", sessionID: "ses_x" })
  assert.equal(shown("notification").length, 2, "another window claimed it")
})

test("a server that is still loading the plugin is asked again soon", async () => {
  let ready = false
  const host = await gui({
    status: () => {
      if (!ready) throw new Error("RPC is unavailable: opencode-scheduler")
      return snapshot()
    },
  })
  assert.equal(host.next.seconds, 3)
  ready = true
  await host.tick()
  assert.ok(host.text().includes("Scheduler running"))
  assert.ok(!host.text().includes("Cannot reach"))
  assert.equal(host.next.seconds, 15)
})
