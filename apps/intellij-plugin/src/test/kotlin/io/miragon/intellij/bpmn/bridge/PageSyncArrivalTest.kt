package io.miragon.intellij.bpmn.bridge

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

class PageSyncArrivalTest {
    // `expected` is a String: a public test method cannot take the internal enum.
    @ParameterizedTest(name = "sync at {0}, Document at {1}: {2}")
    @CsvSource(
        nullValues = ["none"],
        value = [
            "0,    0, CURRENT",
            "1,    1, CURRENT",
            "2,    1, CURRENT",
            "0,    1, BEHIND_DOCUMENT",
            "1,    3, BEHIND_DOCUMENT",
            "none, 0, CURRENT",
            "none, 1, UNVERSIONED_BEHIND_DOCUMENT",
        ],
    )
    fun `judges a page sync against the Document's revision`(
        syncRevision: Long?,
        documentRevision: Long,
        expected: String,
    ) {
        assertEquals(expected, pageSyncArrival(syncRevision, documentRevision).name)
    }

    @ParameterizedTest(name = "{0}: forwarded {1}, coalesce lane {2}")
    @CsvSource(
        nullValues = ["none"],
        value = [
            "CURRENT,                     true,  sync",
            "BEHIND_DOCUMENT,             true,  behindSync",
            "UNVERSIONED_BEHIND_DOCUMENT, false, none",
        ],
    )
    fun `says how the router forwards each arrival`(
        arrival: String,
        forwarded: Boolean,
        coalesceLane: String?,
    ) {
        val policy = PageSyncArrival.valueOf(arrival)
        assertEquals(forwarded, policy.forwarded)
        assertEquals(coalesceLane, policy.coalesceLane)
    }
}
