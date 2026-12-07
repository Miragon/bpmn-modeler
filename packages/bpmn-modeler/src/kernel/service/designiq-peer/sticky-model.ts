/**
 * Pure sticky-model helpers (#117) — the shared vocabulary of the sticky
 * modules: type/kind constants, moddle-tree readers and the canonical
 * ordering. No bpmn-js imports; everything works structurally on moddle
 * elements so the persistence module and tests stay decoupled from the
 * engine.
 */
// SPIKE #2983: copied from design-iq@6c0882d apps/web/src/notations/bpmn-sticky; only this
// import changed (render-only colours, no effect on the XML).
const CD = {
  warningSoft: "#fff4d6",
  schwarz: "#000000",
  warning: "#f5a623",
  dangerSoft: "#fde2e2",
  danger: "#d0021b",
  successSoft: "#e3f6e8",
  success: "#2e9e5b",
  infoSoft: "#e2efff",
  info: "#1f6feb",
};

// FROZEN with the moddle descriptor (sticky-moddle.ts): moddle names a parsed
// element "<descriptor prefix>:<type name>", so the left half MUST equal that
// prefix — drift, and no sticky in any file is recognized any more.
export const STICKY_TYPE = "bpmiq:Sticky"; // legacy-name-ok: left half = the frozen moddle prefix

export const STICKY_KINDS = ["note", "question", "decision", "role"] as const;
export type StickyKind = (typeof STICKY_KINDS)[number];

export const STICKY_SIZE = { width: 120, height: 120 };
export const STICKY_MIN = { width: 60, height: 60 };

/**
 * kind → fill/stroke/dot on the CI palette (§3.3, §3.6): the fill is the
 * opaque -soft tint of its status, the stroke ≥ 3:1 on the canvas and on the
 * fill. Green and amber stay fills with a black contour, red and blue carry
 * the stroke themselves — note = warning, question = danger (an open end),
 * decision = success, role = info. The dot (the Notes panel) is the status
 * colour, beside the kind's name. Literal hex from the tokens mirror: the
 * renderer writes SVG attributes and the context pad a data-URL icon, neither
 * can read a CSS variable. Render-only — the file stores the kind, never a
 * colour.
 */
export const STICKY_COLORS: Record<StickyKind, { fill: string; stroke: string; dot: string }> = {
  note: { fill: CD.warningSoft, stroke: CD.schwarz, dot: CD.warning },
  question: { fill: CD.dangerSoft, stroke: CD.danger, dot: CD.danger },
  decision: { fill: CD.successSoft, stroke: CD.schwarz, dot: CD.success },
  role: { fill: CD.infoSoft, stroke: CD.info, dot: CD.info },
};

/** text on every sticky fill (≥ 10:1 on each) */
export const STICKY_TEXT_COLOR = CD.schwarz;

/** minimal structural view of a moddle element */
export interface ModdleLike {
  $type: string;
  $parent?: ModdleLike;
  [key: string]: unknown;
}

/** the sticky extension element's shape */
export interface StickyModdle extends ModdleLike {
  id: string;
  text?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  kind?: string;
}

/** a diagram-js element hosting a sticky businessObject */
export interface StickyElementLike {
  id: string;
  type?: string;
  businessObject?: ModdleLike;
}

export function isSticky(element: unknown): element is StickyElementLike & { businessObject: StickyModdle } {
  const el = element as StickyElementLike | null;
  return !!el && (el.type === STICKY_TYPE || el.businessObject?.$type === STICKY_TYPE);
}

export function stickyKindOf(sticky: StickyModdle): StickyKind {
  const kind = sticky.kind;
  return (STICKY_KINDS as readonly string[]).includes(kind ?? "") ? (kind as StickyKind) : "note";
}

/** every bpmn:Process in the definitions (plain and collaboration-referenced
 *  processes all live in rootElements) */
export function processesOf(definitions: ModdleLike): ModdleLike[] {
  const roots = (definitions.rootElements as ModdleLike[] | undefined) ?? [];
  return roots.filter((r) => r.$type === "bpmn:Process");
}

/** the stickies persisted on ONE process's extensionElements */
/** the t.BPM maturity flag on bpmn:Definitions — sticky CREATION is gated
 *  on it (#54's reduced palette will key on it too) */
export function isWorkshopMode(definitions: ModdleLike | undefined): boolean {
  return definitions?.mode === "workshop";
}

export function stickiesOf(process: ModdleLike): StickyModdle[] {
  const ext = process.extensionElements as ModdleLike | undefined;
  const values = (ext?.values as ModdleLike[] | undefined) ?? [];
  return values.filter((v): v is StickyModdle => v.$type === STICKY_TYPE);
}

// NB deliberately NO global sort of the values list: convergence comes from
// the shared Y.Text — every client serializes the SAME merged tree order.
// Re-sorting on create would rewrite many sticky lines for one added sticky,
// amplifying CRDT conflict surface for zero convergence gain (review #117).
