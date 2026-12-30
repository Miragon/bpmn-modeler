import { describe, expect, it } from "vitest";

import {
    agentDocument,
    AgentDocument,
    AgentRecords,
    agentsOn,
    isRecordFile,
    MAX_RECORD_BYTES,
    recordedPaths,
    recordsFolderLine,
    resolvedPaths,
} from "./agentRecords";

const NOW = Date.parse("2026-12-27T10:00:00.000Z");
const ORDER: AgentDocument = { scheme: "file", path: "/work/shop/order.bpmn" };
const INVOICE: AgentDocument = { scheme: "file", path: "/work/bills/invoice.bpmn" };

function record(id: string, root: string, path: string, padding = ""): string {
    return JSON.stringify({
        version: 1,
        id,
        user: { name: id, color: "#92610a", colorSlot: 0, kind: "agent" },
        files: [{ root, path, selection: ["Task_1"], expiresAt: "2026-12-27T10:00:10.000Z" }],
        padding,
    });
}

const SHOP = "agent-shop-0000000";
const BILLS = "agent-bills-000000";
const records: AgentRecords = {
    files: {
        [`${SHOP}.json`]: record(SHOP, "/work/shop", "order.bpmn"),
        [`${BILLS}.json`]: record(BILLS, "/work/bills", "invoice.bpmn"),
    },
    realPaths: { [ORDER.path]: ORDER.path, [INVOICE.path]: INVOICE.path },
};
const namesOn = (document: AgentDocument, from: AgentRecords, now = NOW): string[] =>
    agentsOn(document, from, now).map(({ user }) => user.name);

describe("agentDocument", () => {
    it.each([
        ["a file", "file:///work/order.bpmn", { scheme: "file", path: "/work/order.bpmn" }],
        ["an old revision", "git:/work/order.bpmn?%7B%22ref%22%3A%22HEAD%22%7D", undefined],
        ["a designIQ room", "designiq:/room/order.bpmn", undefined],
        ["a scheme that starts like a file's", "files:///work/order.bpmn", undefined],
        ["a new document", "untitled:order.bpmn", undefined],
    ])("reads %s from the document's uri", (_, uri, document) => {
        expect(agentDocument(uri, "/work/order.bpmn")).toEqual(document);
    });
});

describe("isRecordFile", () => {
    it.each([
        ["agent-5f0c9b7e41d0a6c8.json", true],
        ["agent-5f0c9b7e41d0a6c8.json.tmp", false],
        ["README.md", false],
    ])("%s: %s", (name, isRecord) => {
        expect(isRecordFile(name)).toBe(isRecord);
    });
});

describe("agentsOn", () => {
    it("names only the agents on the document", () => {
        expect(namesOn(ORDER, records)).toEqual([SHOP]);
        expect(namesOn(INVOICE, records)).toEqual([BILLS]);
    });

    it("drops an agent once its entry expired, with no new read", () => {
        expect(namesOn(ORDER, records, NOW + 10_000)).toEqual([]);
    });
});

describe("MAX_RECORD_BYTES", () => {
    it("is the size up to which designIQ's rules read a record", () => {
        const bare = record(SHOP, "/work/shop", "order.bpmn").length;
        const recordOf = (bytes: number): AgentRecords => ({
            ...records,
            files: {
                [`${SHOP}.json`]: record(
                    SHOP,
                    "/work/shop",
                    "order.bpmn",
                    "x".repeat(bytes - bare),
                ),
            },
        });

        expect(namesOn(ORDER, recordOf(MAX_RECORD_BYTES))).toEqual([SHOP]);
        expect(namesOn(ORDER, recordOf(MAX_RECORD_BYTES + 1))).toEqual([]);
    });
});

describe("recordedPaths", () => {
    it("names what the records say about any of the documents, each path once", () => {
        expect(recordedPaths([ORDER, INVOICE, ORDER], records, NOW)).toEqual([
            ORDER.path,
            INVOICE.path,
        ]);
    });

    it("asks nothing about a document whose own real path is unknown", () => {
        expect(recordedPaths([ORDER], { ...records, realPaths: {} }, NOW)).toEqual([]);
    });
});

describe("resolvedPaths", () => {
    it("keeps the last real path of one that stopped resolving, and leaves out one that never did", () => {
        const found = [
            ["/link/a", "/real/new-a"],
            ["/link/b", undefined],
            ["/link/c", undefined],
        ] as const;

        expect(resolvedPaths(found, { "/link/a": "/real/a", "/link/b": "/real/b" })).toStrictEqual({
            "/link/a": "/real/new-a",
            "/link/b": "/real/b",
        });
    });

    it("forgets a path nobody asks for any more", () => {
        expect(resolvedPaths([], { "/link/a": "/real/a" })).toEqual({});
    });
});

describe("recordsFolderLine", () => {
    it.each([
        [
            "/home/kim/.designiq/agents",
            true,
            "Local agents are read from /home/kim/.designiq/agents.",
        ],
        [
            "/home/kim/.designiq/agents",
            false,
            "Local agents are read from /home/kim/.designiq/agents, which does not exist yet.",
        ],
        [
            undefined,
            false,
            "Local agents are not shown: there is no home folder to read them from.",
        ],
    ])("%s, exists %s", (folder, exists, line) => {
        expect(recordsFolderLine(folder, exists)).toBe(line);
    });
});
