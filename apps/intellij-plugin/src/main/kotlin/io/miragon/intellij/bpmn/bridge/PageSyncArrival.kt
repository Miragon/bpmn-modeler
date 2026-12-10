package io.miragon.intellij.bpmn.bridge

/**
 * How a page's `SyncDocumentCommand` stands against the Document when it reaches the host, and how the router
 * forwards it. A forwarded sync coalesces in the outbound queue under `<coalesceLane>:<editorId>`.
 */
internal enum class PageSyncArrival(val forwarded: Boolean, val coalesceLane: String?) {
    /** Made at the Document's revision or later: its text may be written back. */
    CURRENT(forwarded = true, coalesceLane = "sync"),

    /**
     * Made at a revision an outside change replaced. Its write is refused by the core's revision check, or by
     * the host's write check when the core has not heard of that change yet, so it only reaches the core to be
     * reported as lost. Its own lane keeps a current sync from removing it; one per editor is enough for the
     * notice.
     */
    BEHIND_DOCUMENT(forwarded = true, coalesceLane = "behindSync"),

    /**
     * Carries no revision after an outside change. While the core still holds revision zero its write passes
     * both checks, so it is dropped.
     */
    UNVERSIONED_BEHIND_DOCUMENT(forwarded = false, coalesceLane = null),
}

internal fun pageSyncArrival(syncRevision: Long?, documentRevision: Long): PageSyncArrival =
    when {
        syncRevision == null ->
            if (documentRevision > 0) PageSyncArrival.UNVERSIONED_BEHIND_DOCUMENT else PageSyncArrival.CURRENT
        syncRevision < documentRevision -> PageSyncArrival.BEHIND_DOCUMENT
        else -> PageSyncArrival.CURRENT
    }
