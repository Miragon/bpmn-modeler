import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { renameIn } from "./bpmnTextFacts";
import {
    type CrossingEvidence,
    crossingOf,
    documentNamesOf,
    drawnWinnerOf,
    firstLandedOf,
    type NameWinner,
    roomWinnerOf,
    sameElementVerdict,
    type SameElementWinners,
    winnerOf,
} from "./sameElement";

const ROOM = readFileSync(new URL("../fixtures/processes/order.bpmn", import.meta.url), "utf8");
const ID = "Task_ShipOrder";
const NAMES = { before: "Ship order", ours: "Ours 3", peers: "Peer 3" };

describe("winnerOf", () => {
    it.each([
        ["Ours 3", "ours"],
        ["Peer 3", "peers"],
        ["Ship order", "before"],
        ["Ours 3Peer 3", "mixed"],
        ["", "mixed"],
        [null, "missing"],
    ] as const)("reads %j as %s", (name, winner) => {
        expect(winnerOf(name, NAMES)).toBe(winner);
    });

    it("reads an empty name as the name before when that was empty too", () => {
        expect(winnerOf("", { ...NAMES, before: "" })).toBe("before");
    });
});

describe("drawnWinnerOf", () => {
    it.each([
        ["Ours\n3", "ours"],
        ["Peer 3", "peers"],
        ["Ours 3 Peer 3", "mixed"],
        [null, "missing"],
    ] as const)("reads the drawn label %j as %s, whatever its wrapping", (label, winner) => {
        expect(drawnWinnerOf(label, NAMES)).toBe(winner);
    });
});

describe("roomWinnerOf", () => {
    it("reads the element's name in the room", () => {
        expect(roomWinnerOf(renameIn(ROOM, ID, "Peer 3"), ID, NAMES)).toBe("peers");
    });

    it("tells a room with no diagram as unreadable", () => {
        expect(roomWinnerOf("", ID, NAMES)).toBe("unreadable");
    });
});

describe("documentNamesOf", () => {
    it("lists the names the document took in turn, each once in a row", () => {
        const texts = [
            renameIn(ROOM, "Task_CheckOrder", "Primer 3"),
            renameIn(ROOM, ID, "Ours 3"),
            renameIn(renameIn(ROOM, ID, "Ours 3"), "Task_CheckOrder", "x"),
            renameIn(ROOM, ID, "Ours 3Peer 3"),
        ].map((text) => ({ at: 0, text }));
        expect(documentNamesOf(texts, ID, NAMES)).toEqual(["before", "ours", "mixed"]);
    });
});

describe("firstLandedOf", () => {
    it.each([
        [["before", "mixed", "ours"], "ours"],
        [["peers", "ours"], "peers"],
        [["before", "mixed"], null],
        [[], null],
    ] as const)("reads %j as %s first", (documentNames, first) => {
        expect(firstLandedOf(documentNames)).toBe(first);
    });
});

function evidence(overrides: Partial<CrossingEvidence> = {}): CrossingEvidence {
    return {
        aim: "throttleHeld",
        aimMissed: null,
        made: true,
        drop: null,
        ourWriteRefused: false,
        designIqRefusals: 0,
        documentNames: [],
        peerSawOurs: false,
        editorOpenAtEnter: true,
        peerShownBeforeEnter: false,
        ...overrides,
    };
}

describe("crossingOf", () => {
    it.each([
        [
            "a host drop of a refused merge",
            { drop: { source: "host", reason: "sameLines" }, documentNames: ["peers"] },
            { order: "peerFirst", path: "hostMergeRefused", dropReason: "sameLines" },
        ],
        [
            "a host drop of keptChanging",
            { drop: { source: "host", reason: "keptChanging" } },
            { order: "peerFirst", path: "hostMergeRefused", dropReason: "keptChanging" },
        ],
        [
            "our write refused by VS Code, then dropped",
            { drop: { source: "host", reason: "sameLines" }, ourWriteRefused: true },
            { order: "peerFirst", path: "vsCodeRefusedOurs", dropReason: "sameLines" },
        ],
        [
            "a page loss after the editor closed",
            { drop: { source: "page", reason: null }, editorOpenAtEnter: false },
            { order: "peerFirst", path: "pageLabelLoss", dropReason: null },
        ],
        [
            "a page loss after the peer's change was drawn",
            { drop: { source: "page", reason: null }, peerShownBeforeEnter: true },
            { order: "peerFirst", path: "pageLabelLoss", dropReason: null },
        ],
        [
            "designIQ's pull refused after ours landed",
            { aim: "vsCodeBand", designIqRefusals: 1, documentNames: ["ours"] },
            { order: "oursFirst", path: "designIqRefused", dropReason: null },
        ],
        [
            "a held peer that wrote blind",
            { aim: "roomCrossing", documentNames: ["ours", "mixed"] },
            { order: "oursFirst", path: "roomCrossing", dropReason: null },
        ],
        [
            "a blind band write with no refusal",
            { aim: "vsCodeBand", documentNames: ["ours", "mixed"] },
            { order: "oursFirst", path: "bandWithoutRefusal", dropReason: null },
        ],
        [
            "a held throttle whose peer came after ours",
            { documentNames: ["ours", "peers"] },
            { order: "oursFirst", path: "peerLate", dropReason: null },
        ],
        [
            "a page warning with nothing showing the peer first",
            {
                drop: { source: "page", reason: null },
                peerShownBeforeEnter: false,
                documentNames: ["peers"],
            },
            { order: "peerFirst", path: "lostUnexplained", dropReason: null },
        ],
        [
            "a peer that saw our name",
            { aim: "vsCodeBand", peerSawOurs: true, documentNames: ["ours", "peers"] },
            { order: "none", path: "sequentialOursThenPeer", dropReason: null },
        ],
        [
            "our name landing on the peer's without a drop as peer first",
            { documentNames: ["peers", "ours"] },
            { order: "peerFirst", path: "oursOverPeer", dropReason: null },
        ],
        [
            "the peer's name in the document, ours never and no drop, as peer first",
            { documentNames: ["peers"] },
            { order: "peerFirst", path: "lostUnexplained", dropReason: null },
        ],
        [
            "neither name in the document",
            { documentNames: ["before"] },
            { order: "none", path: "neitherLanded", dropReason: null },
        ],
        [
            "an aim that missed",
            { aimMissed: "editorNotReopened", documentNames: ["peers"] },
            { order: "none", path: "aimMissed", dropReason: null },
        ],
        [
            "an edit never made",
            { made: false, documentNames: ["peers"] },
            { order: "none", path: "notMade", dropReason: null },
        ],
    ] as const)("tells %s", (_name, overrides, crossing) => {
        expect(crossingOf(evidence(overrides as Partial<CrossingEvidence>))).toEqual(crossing);
    });

    it("ignores a page warning when our name reached the document", () => {
        expect(
            crossingOf(
                evidence({
                    aim: "roomCrossing",
                    drop: { source: "page", reason: null },
                    editorOpenAtEnter: false,
                    documentNames: ["ours"],
                }),
            ),
        ).toMatchObject({ order: "oursFirst", path: "roomCrossing" });
    });
});

const all = (winner: NameWinner): SameElementWinners => ({
    room: winner,
    document: winner,
    canvas: winner,
});
const PEER_FIRST = {
    order: "peerFirst",
    path: "hostMergeRefused",
    dropReason: "sameLines",
} as const;
const named = {
    namesElement: true,
    by: "nameBefore",
    namesTypedText: false,
    namesOtherElements: false,
} as const;

describe("sameElementVerdict", () => {
    it.each([
        [
            "the peer wins and the notice names the element",
            PEER_FIRST,
            all("peers"),
            named,
            "peerWonAndTold",
        ],
        ["the peer wins with no notice", PEER_FIRST, all("peers"), null, "peerWonSilently"],
        [
            "the peer wins with a notice that names nothing",
            PEER_FIRST,
            all("peers"),
            { ...named, namesElement: false, by: null },
            "peerWonSilently",
        ],
        ["ours wins everywhere", PEER_FIRST, all("ours"), null, "oursWon"],
        ["a mixed name everywhere", PEER_FIRST, all("mixed"), null, "mixed"],
        ["the views disagree", PEER_FIRST, { ...all("peers"), canvas: "ours" }, named, "split"],
        ["both renames lost", PEER_FIRST, all("before"), named, "bothLost"],
        ["the element gone", PEER_FIRST, all("missing"), named, "elementMissing"],
        [
            "no crossing",
            { order: "none", path: "aimMissed", dropReason: null },
            all("peers"),
            named,
            "notACrossing",
        ],
    ] as const)("judges %s", (_name, crossing, winners, notice, verdict) => {
        expect(sameElementVerdict(crossing, winners, notice)).toBe(verdict);
    });
});
