package io.miragon.intellij.bpmn.bridge

/** How a page's `SyncDocumentCommand` stands against the Document when it reaches the host. */
internal enum class PageSyncArrival {
    /** Made at the Document's revision or later: its text may be written back and may answer a page flush. */
    CURRENT,

    /**
     * Made at a revision an outside change replaced. Its write is refused by the core's revision check, or by
     * the host's write check when the core has not heard of that change yet, so it only reaches the core to be
     * reported as lost.
     */
    BEHIND_DOCUMENT,

    /**
     * Carries no revision after an outside change. While the core still holds revision zero its write passes
     * both checks, so it is dropped.
     */
    UNVERSIONED_BEHIND_DOCUMENT,
}

internal fun pageSyncArrival(syncRevision: Long?, documentRevision: Long): PageSyncArrival =
    when {
        syncRevision == null ->
            if (documentRevision > 0) PageSyncArrival.UNVERSIONED_BEHIND_DOCUMENT else PageSyncArrival.CURRENT
        syncRevision < documentRevision -> PageSyncArrival.BEHIND_DOCUMENT
        else -> PageSyncArrival.CURRENT
    }
