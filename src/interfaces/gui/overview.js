// The Schedules overview: active runs, jobs and finished runs. Drawn in the side panel and in a dialog on Home.
import ui from "@opencode/ui"
import { activeRuns, ago, describeJob, duration, project, statusKind } from "./model.js"
import { dot, meta, problem, title } from "./parts.js"

const FINISHED = 30

/**
 * @typedef {import("./model.js").Job} Job
 * @typedef {import("./model.js").Run} Run
 * @typedef {{
 *   data: import("./model.js").Snapshot | undefined, error: string | undefined, busy: string | undefined,
 *   create: () => void, settings: () => void, refresh: () => void, openSession: (sessionID?: string | null) => void,
 *   run: (job: Job) => void, edit: (job: Job) => void, more: (job: Job, anchorKey: string) => void, toggle: (job: Job, enabled: boolean) => void,
 *   terminal: (run: Run) => void, stop: (run: Run) => void, clear: () => void,
 * }} OverviewProps
 */

const card = (/** @type {string} */ key, /** @type {(UiNode | false)[]} */ children, /** @type {UiBoxProps} */ extra = {}) =>
  ui.col({ key, w: "full", gap: 6, px: 12, py: 10, radius: 8, fill: "surface-1", border: "border-weak", ...extra }, children)

const section = (/** @type {string} */ name, /** @type {UiNode | false} */ aside, /** @type {(UiNode | false)[]} */ children) =>
  ui.col({ w: "full", gap: 8 }, [
    ui.row({ w: "full", gap: 8, align: "center", minH: 24 }, [ui.text(name, { size: 12, weight: "semibold", color: "text-strong", role: "heading" }), ui.spacer(), aside]),
    ...children,
  ])

const empty = (/** @type {string} */ text) => ui.text(text, { size: 12, color: "text-weaker", wrap: true })

/** @param {Run} run @param {OverviewProps} p */
function runCard(run, p) {
  const waiting = run.status === "waiting"
  const key = `run-${run.sessionID}`
  return card(
    key,
    [
      ui.row({ w: "full", gap: 8, align: "center" }, [
        dot(statusKind(run.status)),
        title(`${run.jobId} #${run.runNo}`),
        ui.spacer(),
        meta(waiting ? "needs your answer" : `running ${duration(run.startedAt, undefined)}`, { shrink: false, color: waiting ? "status-warning" : "text-weak" }),
      ]),
      meta([project(run.directory), `started ${ago(run.startedAt)}`, run.reason].filter(Boolean).join(" · ")),
      ui.row({ w: "full", gap: 6, wrap: true, pt: 2 }, [
        ui.button({ key: `${key}-open`, text: waiting ? "Answer" : "Open session", size: "small", variant: waiting ? "contrast" : "neutral", icon: "arrow-up-right", onPress: () => p.openSession(run.sessionID) }),
        ui.button({ key: `${key}-terminal`, text: "Terminal", size: "small", variant: "ghost", icon: "terminal", onPress: () => p.terminal(run) }),
        ui.button({ key: `${key}-stop`, text: "Stop", size: "small", variant: "ghost-muted", icon: "stop", loading: p.busy === `stop:${run.sessionID}`, onPress: () => p.stop(run) }),
      ]),
    ],
    waiting ? { border: "status-warning" } : {},
  )
}

/** @param {Job} job @param {OverviewProps} p */
function jobCard(job, p) {
  const key = `job-${job.id}`
  return card(key, [
    ui.row({ w: "full", gap: 8, align: "center" }, [
      dot(job.enabled ? statusKind(job.lastStatus) : "off"),
      title(job.id),
      ui.spacer(),
      ui.switch({ key: `${key}-enabled`, checked: job.enabled, label: `${job.id}: ${job.enabled ? "enabled" : "paused"}`, onChange: (event) => p.toggle(job, Boolean(event.checked)) }),
    ]),
    ui.row({ w: "full", gap: 6, align: "center" }, [meta(job.schedule, { mono: true, color: "text-base" }), meta(`· ${describeJob(job)} · ${project(job.directory)}`)]),
    meta(`next ${job.enabled ? ago(job.nextRunAt) : "paused"} · last ${ago(job.lastRunAt)}${job.lastStatus ? ` (${job.lastStatus})` : ""} · ${job.runs} runs`),
    job.lastError ? problem(job.lastError) : false,
    ui.row({ w: "full", gap: 6, align: "center", pt: 2 }, [
      ui.button({ key: `${key}-run`, text: "Run now", size: "small", icon: "arrow-right", loading: p.busy === `run:${job.id}`, onPress: () => p.run(job) }),
      ui.button({ key: `${key}-edit`, text: "Edit", size: "small", variant: "ghost", icon: "edit", onPress: () => p.edit(job) }),
      ui.iconButton({ key: `${key}-more`, icon: "dot-grid", size: "small", label: `More actions for ${job.id}`, menuTrigger: true, onPress: () => p.more(job, `${key}-more`) }),
    ]),
  ])
}

/** @param {Run} run @param {number} index @param {OverviewProps} p */
function finishedRow(run, index, p) {
  return ui.row(
    {
      key: `finished-${index}`, w: "full", gap: 10, align: "center", px: 6, py: 5, radius: 6, help: run.error ?? run.status,
      ...(run.sessionID ? { role: "button", label: `Open ${run.jobId} #${run.runNo}`, hover: "surface-hover", onPress: () => p.openSession(run.sessionID) } : {}),
    },
    [
      dot(statusKind(run.status)),
      ui.col({ grow: 1, shrink: true, minW: 0 }, [
        title(`${run.jobId} #${run.runNo}`, { weight: "medium" }),
        meta([run.status, duration(run.startedAt, run.finishedAt), project(run.directory)].filter(Boolean).join(" · ")),
      ]),
      meta(ago(run.finishedAt), { shrink: false }),
    ],
  )
}

/** @param {OverviewProps} p */
export function overview(p) {
  const { data } = p
  const { waiting, running } = activeRuns(data)
  const active = [...waiting, ...running]
  const history = (data?.history ?? []).slice(0, FINISHED)
  const status = data?.leader ? `Scheduler running · pid ${data.leader.pid}` : data ? "Scheduler not running" : p.error ? "Scheduler not reachable" : "Loading…"
  return ui.col({ w: "full", pad: 16, gap: 20 }, [
    ui.row({ w: "full", gap: 8, align: "center" }, [
      dot(data?.leader ? "ok" : "off"),
      meta(status),
      ui.spacer(),
      ui.button({ key: "scheduler-new", text: "New schedule", size: "small", icon: "plus", onPress: p.create }),
      ui.iconButton({ key: "scheduler-settings", icon: "settings-gear", size: "small", label: "Scheduler settings", help: "Scheduler settings", onPress: p.settings }),
      ui.iconButton({ key: "scheduler-refresh", icon: "refresh", size: "small", label: "Refresh", help: "Refresh", onPress: p.refresh }),
    ]),
    p.error ? problem(`Cannot reach the scheduler: ${p.error}`) : false,
    section("Active", meta(String(active.length)), active.length ? active.map((run) => runCard(run, p)) : [empty("Nothing running right now.")]),
    section("Schedules", meta(String(data?.jobs.length ?? 0)), [
      ...(data?.jobs.length ? data.jobs.map((job) => jobCard(job, p)) : [empty('No schedules yet. Click New schedule, or ask the agent ("schedule the triage skill every weekday at 9").')]),
      ...(data?.errors ?? []).map((text) => problem(text)),
    ]),
    section(
      "Finished",
      history.length ? ui.button({ key: "scheduler-clear", text: "Clear", size: "small", variant: "ghost-muted", loading: p.busy === "clear", onPress: p.clear }) : false,
      history.length ? [ui.col({ w: "full" }, history.map((run, index) => finishedRow(run, index, p)))] : [empty("No finished runs yet.")],
    ),
  ])
}
