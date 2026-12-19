/**
 * Pure sticky-model helpers (#117) — the shared vocabulary of the sticky
 * modules: type/kind constants, moddle-tree readers and the canonical
 * ordering. No bpmn-js imports; everything works structurally on moddle
 * elements so the persistence module and tests stay decoupled from the
 * engine.
 */
// Copied from design-iq@6c0882d (MIT) apps/web/src/notations/bpmn-sticky, without its
// render-only kinds and colours, which do not reach the XML.

// FROZEN with the moddle descriptor (sticky-moddle.ts): moddle names a parsed
// element "<descriptor prefix>:<type name>", so the left half MUST equal that
// prefix — drift, and no sticky in any file is recognized any more.
export const STICKY_TYPE = "bpmiq:Sticky"; // legacy-name-ok: left half = the frozen moddle prefix

export const STICKY_SIZE = { width: 120, height: 120 };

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

export function isSticky(
    element: unknown,
): element is StickyElementLike & { businessObject: StickyModdle } {
    const el = element as StickyElementLike | null;
    return !!el && (el.type === STICKY_TYPE || el.businessObject?.$type === STICKY_TYPE);
}

/** every bpmn:Process in the definitions (plain and collaboration-referenced
 *  processes all live in rootElements) */
export function processesOf(definitions: ModdleLike): ModdleLike[] {
    const roots = (definitions.rootElements as ModdleLike[] | undefined) ?? [];
    return roots.filter((r) => r.$type === "bpmn:Process");
}

/** the stickies persisted on ONE process's extensionElements */
export function stickiesOf(process: ModdleLike): StickyModdle[] {
    const ext = process.extensionElements as ModdleLike | undefined;
    const values = (ext?.values as ModdleLike[] | undefined) ?? [];
    return values.filter((v): v is StickyModdle => v.$type === STICKY_TYPE);
}

// NB deliberately NO global sort of the values list: convergence comes from
// the shared Y.Text — every client serializes the SAME merged tree order.
// Re-sorting on create would rewrite many sticky lines for one added sticky,
// amplifying CRDT conflict surface for zero convergence gain (review #117).
