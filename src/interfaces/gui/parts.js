// Small building blocks shared by the overview, the editor and the settings dialog.
import ui from "@opencode/ui"

/** @type {Record<string, SemanticToken>} */
export const STATUS_COLOR = { waiting: "status-warning", running: "status-info", ok: "status-success", off: "icon-weaker", error: "status-danger" }

/** @param {string} kind */
export const dot = (kind) => ui.box({ w: 8, h: 8, radius: 4, shrink: false, fill: STATUS_COLOR[kind] })

/** One quiet line that ends in an ellipsis. @param {string} text @param {UiTextProps} [extra] */
export const meta = (text, extra = {}) => ui.text(text, { size: 12, color: "text-weak", truncate: true, shrink: true, minW: 0, ...extra })

/** @param {string} text @param {UiTextProps} [extra] */
export const title = (text, extra = {}) => ui.text(text, { size: 13, weight: "semibold", color: "text-strong", truncate: true, shrink: true, minW: 0, ...extra })

/** @param {string} text @param {UiTextProps} [extra] */
export const problem = (text, extra = {}) => ui.text(text, { size: 12, color: "status-danger", wrap: true, selectable: true, ...extra })

/** A labelled control with a hint below. @param {string} label @param {(UiNode | false)[]} children @param {string} [hint] @param {UiBoxProps} [extra] */
export const labelled = (label, children, hint, extra = {}) =>
  ui.col({ w: "full", gap: 5, ...extra }, [
    ui.text(label, { size: 12, weight: "semibold", color: "text-strong" }),
    ...children,
    hint ? ui.text(hint, { size: 12, color: "text-weaker", wrap: true }) : false,
  ])

/** @param {string} key @param {string} label @param {string} value @param {[string, string][]} options @param {(value: string) => void} onChange @param {Partial<UiSelectProps>} [extra] */
export const select = (key, label, value, options, onChange, extra = {}) =>
  ui.select({
    key,
    label,
    value,
    options: options.map(([id, text]) => ({ value: id, label: text })),
    onChange: (event) => {
      if (typeof event.value === "string") onChange(event.value)
    },
    ...extra,
  })

/** A dialog: header, scrolling body, footer. @param {string} key @param {UiDialogHeaderProps} header @param {(UiNode | false)[]} body @param {(UiNode | false)[]} footer @param {boolean} fill  fills a fixed-height dialog */
export const dialogFrame = (key, header, body, footer, fill) =>
  ui.col({ key, w: "full", ...(fill ? { h: "full" } : {}) }, [
    ui.dialogHeader(header),
    ui.col({ key: `${key}-scroll`, w: "full", scrollY: true, minH: 0, shrink: true, ...(fill ? { grow: 1 } : { maxH: 560 }) }, [ui.col({ w: "full", px: 16, pt: 4, pb: 16, gap: 16 }, body)]),
    footer.length ? ui.row({ w: "full", px: 16, py: 14, gap: 8, align: "center", shrink: false }, footer) : false,
  ])
