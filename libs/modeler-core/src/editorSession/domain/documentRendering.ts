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
