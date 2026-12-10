/**
 * Who renders an open editor again after its document changed.
 *
 * - `on-host-document-change`: the host reports a change of the document, the
 *   core's own writes included, and the editor renders it.
 * - `host-driven`: the host owns the document revision and tells the core about
 *   outside changes only, so the editor must not render on a change event of
 *   its own: the host reports none for the core's write, and a local render
 *   would desync the revision.
 */
export type DocumentRendering = "on-host-document-change" | "host-driven";

/**
 * Whether the core counts the document's revisions itself, so the text it
 * keeps for each revision is exact and a page edit made against a replaced
 * one can be merged.
 */
export function coreCountsRevisions(rendering: DocumentRendering): boolean {
    return rendering === "on-host-document-change";
}
