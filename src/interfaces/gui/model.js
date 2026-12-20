// Pure logic of the desktop GUI: weekday rules <-> cron, editor drafts, instruction tokens, formatting.
// No host imports, so it also loads in plain Node (test/gui.test.js).

/**
 * @typedef {{ days: number[], hour: string, minute: string }} Rule
 * @typedef {{ question: boolean, permission: boolean, done: boolean, error: boolean }} Notify
 * @typedef {{ jobId: string, sessionID?: string, runNo: number, status: string, reason?: string, directory?: string, startedAt?: string, finishedAt?: string, error?: string }} Run
 * @typedef {{ id: string, schedule: string, enabled: boolean, skill?: string, command?: string, prompt?: string, directory: string, agent?: string, model?: string, session?: string, permissions?: string, open?: string, timeout?: string, notify?: Partial<Notify>, nextRunAt: string | null, lastRunAt: string | null, lastStatus: string | null, lastError: string | null, runs: number, lastSessionID?: string | null }} Job
 * @typedef {{ open: string, target: string, terminal: string, attachServer: string, catchUp: boolean, notifier: string }} Settings
 * @typedef {{ sessionID: string, at: string }} OpenRequest
 * @typedef {{ now: string, settings?: Settings, leader: { pid: number, since: string } | null, jobs: Job[], active: Run[], history: Run[], errors: string[], openRequest?: OpenRequest | null }} Snapshot
 * @typedef {{ ok: boolean, next?: string[], note?: string, error?: string }} Preview
 * @typedef {{ id: string, directory: string, schedule: string, prompt: string, command: string, model: string, timeout: string }} Texts  the editor's text fields
 * @typedef {{ mode: string, rules: Rule[], session: string, permissions: string, open: string, enabled: boolean, notify: Notify }} Choices  the editor's other controls
 */

export const WEEKDAYS = [1, 2, 3, 4, 5]
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]

/** @type {[number, string][]} */
export const DAYS = [[1, "Mo"], [2, "Tu"], [3, "We"], [4, "Th"], [5, "Fr"], [6, "Sa"], [0, "Su"]]

/** @type {[string, string][]} */
export const PRESETS = [["Every hour", "@hourly"], ["Every 30 minutes", "every 30m"], ["Continuous (5 min cooldown)", "continuous 5m"]]

const two = (/** @type {number | string} */ n) => String(n).padStart(2, "0")
export const HOURS = Array.from({ length: 24 }, (_, h) => two(h))
export const MINUTES = Array.from({ length: 12 }, (_, i) => two(i * 5))

/** [1,2,3,5] -> "1-3,5"; all days -> "*" @param {number[]} days */
export function dowField(days) {
  const sorted = [...new Set(days)].sort((a, b) => a - b)
  if (sorted.length === 7) return "*"
  const parts = []
  for (let i = 0; i < sorted.length; i++) {
    let end = i
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++
    parts.push(end - i >= 2 ? `${sorted[i]}-${sorted[end]}` : sorted.slice(i, end + 1).join(","))
    i = end
  }
  return parts.join(",")
}

/** @param {Rule[]} rules */
export function rulesToCron(rules) {
  return rules
    .filter((rule) => rule.days.length)
    .map((rule) => `${Number(rule.minute)} ${Number(rule.hour)} * * ${dowField(rule.days)}`)
    .join("; ")
}

/** "0 9 * * 1-3; 0 13 * * 1-5" -> rules, or undefined when the spec is not plain weekly times. @param {string} spec */
export function cronToRules(spec) {
  const parts = spec.split(/\s*[;\n]\s*/).filter(Boolean)
  if (!parts.length) return undefined
  /** @type {Rule[]} */
  const rules = []
  for (const part of parts) {
    const m = part.trim().match(/^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+([\d,*-]+)$/)
    if (!m || Number(m[1]) > 59 || Number(m[2]) > 23) return undefined
    /** @type {Set<number>} */
    const days = new Set()
    for (const item of m[3].split(",")) {
      if (item === "*") EVERY_DAY.forEach((d) => days.add(d))
      else {
        const [a, b = a] = item.split("-").map(Number)
        if (!(a >= 0 && b <= 7 && a <= b)) return undefined
        for (let d = a; d <= b; d++) days.add(d % 7)
      }
    }
    rules.push({ days: [...days], hour: two(m[2]), minute: two(m[1]) })
  }
  return rules
}

/** @param {Rule} rule */
export function describeRule(rule) {
  const set = new Set(rule.days)
  const weekdays = set.size === 5 && WEEKDAYS.every((d) => set.has(d))
  const label = set.size === 7 ? "Every day" : weekdays ? "Mon–Fri" : DAYS.filter(([d]) => set.has(d)).map(([, l]) => l).join(", ")
  return `${label || "no days"} at ${rule.hour}:${rule.minute}`
}

/** A job (or none, for a new one) as the editor's state. @param {Job | undefined} job @param {string} directory @returns {{ texts: Texts, choices: Choices }} */
export function toDraft(job, directory) {
  const schedule = job?.schedule ?? "0 9 * * 1-5"
  const rules = cronToRules(schedule)
  // Older jobs keep skill/agent in their own fields; the editor shows them as tokens in the instructions.
  const tokens = [job?.agent && `@agent:${job.agent}`, job?.skill && `@skill:${job.skill}`]
  return {
    texts: {
      id: job?.id ?? "",
      directory: job?.directory ?? directory,
      schedule,
      prompt: [...tokens, job?.prompt].filter(Boolean).join(" "),
      command: job?.command ?? "",
      model: job?.model ?? "",
      timeout: job?.timeout ?? "",
    },
    choices: {
      mode: rules ? "weekly" : "custom",
      rules: rules ?? [{ days: [...WEEKDAYS], hour: "09", minute: "00" }],
      session: job?.session ?? "new",
      permissions: job?.permissions ?? "ask",
      open: job?.open ?? "",
      enabled: job?.enabled ?? true,
      notify: { question: true, permission: true, done: true, error: true, ...job?.notify },
    },
  }
}

/** @param {Texts} texts @param {Choices} choices */
export const scheduleOf = (texts, choices) => (choices.mode === "weekly" ? rulesToCron(choices.rules) : texts.schedule.trim())

/** Editor state -> job input; the server drops empty strings. @param {Texts} texts @param {Choices} choices */
export function fromDraft(texts, choices) {
  const { mode, rules, notify, ...rest } = choices
  return {
    ...rest,
    ...texts,
    id: texts.id.trim(),
    directory: texts.directory.trim(),
    command: texts.command.trim().replace(/^\//, ""),
    skill: "",
    agent: "",
    schedule: scheduleOf(texts, choices),
    ...(Object.values(notify).every(Boolean) ? {} : { notify: { ...notify } }),
  }
}

/** What keeps the draft from being saved, or undefined. @param {Texts} texts @param {Choices} choices @param {Preview | undefined} preview */
export function draftProblem(texts, choices, preview) {
  if (!texts.id.trim()) return "Give the schedule a name."
  if (!texts.prompt.trim() && !texts.command.trim()) return "Write instructions (add a skill or agent with the buttons), or set a slash command."
  if (choices.mode === "weekly" && !choices.rules.some((rule) => rule.days.length)) return "Pick at least one weekday."
  if (preview && !preview.ok) return `Schedule: ${preview.error}`
  return undefined
}

export const validName = (/** @type {string} */ id) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(id)

/** @param {string} text */
export function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64)
}

/** Put @skill:name / @agent:name at the caret, spaced from its neighbours. @param {string} text @param {number} at @param {string} token */
export function insertToken(text, at, token) {
  const before = text.slice(0, at)
  const after = text.slice(at)
  const insert = `${before && !/\s$/.test(before) ? " " : ""}${token}${/^\s/.test(after) ? "" : " "}`
  return { text: before + insert + after, caret: before.length + insert.length }
}

/** The skills and agents the instructions name: ["skill triage", "agent build"]. @param {string} prompt */
export function references(prompt) {
  return [...prompt.matchAll(/@(skill|agent):([A-Za-z0-9](?:[\w.-]*[A-Za-z0-9])?)/g)].map(([, kind, name]) => `${kind} ${name}`)
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** "in 5m", "3h ago", "–" @param {string | null | undefined} iso */
export function ago(iso, now = Date.now()) {
  if (!iso) return "–"
  const diff = Date.parse(iso) - now
  const abs = Math.abs(diff)
  const text = abs < MINUTE ? `${Math.round(abs / 1000)}s` : abs < HOUR ? `${Math.round(abs / MINUTE)}m` : abs < DAY ? `${Math.round(abs / HOUR)}h` : `${Math.round(abs / DAY)}d`
  return diff >= 0 ? `in ${text}` : `${text} ago`
}

/** @param {string | undefined} from @param {string | undefined} to */
export function duration(from, to, now = Date.now()) {
  if (!from) return ""
  const ms = (to ? Date.parse(to) : now) - Date.parse(from)
  if (ms < MINUTE) return `${Math.max(0, Math.round(ms / 1000))}s`
  if (ms < HOUR) return `${Math.round(ms / MINUTE)}m`
  const minutes = Math.round(ms / MINUTE)
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "Mon, Dec 21, 09:00" in local time @param {string} iso */
export function when(iso) {
  const d = new Date(iso)
  return `${WEEKDAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}, ${two(d.getHours())}:${two(d.getMinutes())}`
}

/** @param {Preview | undefined} preview */
export function previewText(preview) {
  if (!preview) return "…"
  if (!preview.ok) return preview.error ?? "Invalid schedule"
  return preview.note ?? `next: ${(preview.next ?? []).map(when).join(" · ") || "never"}`
}

/** @param {string | undefined} directory */
export const project = (directory) => (directory ? directory.split("/").filter(Boolean).pop() ?? directory : "")

/** What a job runs: "skill triage", "/update-deps" or "prompt". @param {Job} job */
export function describeJob(job) {
  const parts = [job.skill && `skill ${job.skill}`, job.command && `/${job.command}`].filter(Boolean)
  return parts.length ? parts.join(" · ") : "prompt"
}

/** @param {string | null | undefined} status @returns {"waiting" | "running" | "ok" | "off" | "error"} */
export function statusKind(status) {
  if (status === "waiting" || status === "running") return status
  if (status === "succeeded") return "ok"
  return status ? "error" : "off"
}

/** Runs that need an answer come first. @param {Snapshot | undefined} data */
export function activeRuns(data) {
  const active = data?.active ?? []
  const waiting = active.filter((run) => run.status === "waiting")
  return { waiting, running: active.filter((run) => run.status !== "waiting") }
}
