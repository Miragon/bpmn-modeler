import { describe, expect, it } from "vitest";

import { droppedEditLogLine } from "../../../../../../libs/modeler-core/src/editorSession/domain/droppedEditNotice";
import { nameIn, renameIn } from "../../domain/bpmnTextFacts";
import { FIXTURE_PROFILES } from "../../domain/fixtureCatalog";
import { FakeChain, runOn } from "../testing/FakeChain";
import { SameElementOursFirst } from "./sameElementOursFirst";
import { SameElementPeerFirst } from "./sameElementPeerFirst";

const { ours, peers } = FIXTURE_PROFILES.order.elements;

/** A chain whose label editor shows the typed name until Enter commits or drops it. */
function editingChain(): FakeChain {
    const chain = new FakeChain();
    chain.labelEditorOpen = true;
    chain.recordsChanges = true;
    return chain;
}

let documentAtEnter: string | null = null;

/** The host's answer to a rename made against an older revision of the same line. */
function dropOnEnter(chain: FakeChain): void {
    chain.onPress = (key) => {
        if (key !== "Enter") return;
        documentAtEnter = nameIn(chain.document?.text ?? "", ours);
        const now = Date.now();
        chain.ourLines.push({
            at: now,
            level: "warning",
            text: droppedEditLogLine("order.bpmn", "staleRevision", {
                via: "sync",
                documentRevision: 2,
                refusedMerge: "sameLines",
                editedElements: [{ elementId: ours, elementName: "Ship order" }],
            }),
        });
        chain.shownNotices.push({
            at: now,
            text: 'Your last edit of "Ship order" in order.bpmn was discarded: the file changed at the same time.',
        });
    };
}

describe("same-element-peer-first", () => {
    it("writes the primer, then the peer's rename, and presses Enter once the document holds it", async () => {
        const chain = editingChain();
        dropOnEnter(chain);
        const [verdict] = await runOn(chain, [{ scenario: new SameElementPeerFirst(), tries: 1 }]);
        expect(chain.events.slice(0, 4)).toEqual([
            "Control+A",
            "peer write",
            "peer write",
            "Enter",
        ]);
        expect(documentAtEnter).toBe("Peer 0");
        expect(nameIn(chain.room, peers)).toBe("Primer 0");
        expect(verdict.sameElement).toMatchObject({
            aim: "throttleHeld",
            crossing: { order: "peerFirst", path: "hostMergeRefused", dropReason: "sameLines" },
            winners: { room: "peers", document: "peers", canvas: "peers" },
            verdict: "peerWonAndTold",
        });
        expect(verdict.lostEdit).toMatchObject({ outcome: "timed" });
        expect(verdict.local).toBe("lostWithNotice");
    });

    it("counts the typed name as lost when the primer's import closes the editor for good", async () => {
        const chain = editingChain();
        chain.onWrite = (text) => {
            chain.labelEditorOpen = false;
            return text;
        };
        const [verdict] = await runOn(chain, [{ scenario: new SameElementPeerFirst(), tries: 1 }]);
        expect(chain.events).not.toContain("Enter");
        expect(verdict.local).toBe("lostSilently");
        expect(verdict.sameElement).toMatchObject({
            aimMissed: "editorNotReopened",
            crossing: { order: "none", path: "aimMissed" },
        });
        expect(verdict.findings).toContain(
            "the label editor the primer's import closed did not reopen with our typed name",
        );
    });

    it("gives the aim up, and drops the typed name, when the editor reopens too late", async () => {
        const chain = editingChain();
        chain.onWrite = (text) => {
            chain.labelEditorOpen = false;
            setTimeout(() => (chain.labelEditorOpen = true), 500);
            return text;
        };
        const [verdict] = await runOn(chain, [{ scenario: new SameElementPeerFirst(), tries: 1 }]);
        expect(chain.events).toContain("Escape");
        expect(chain.events).not.toContain("Enter");
        expect(verdict.local).toBe("none");
        expect(verdict.sameElement).toMatchObject({
            aimMissed: "editorReopenedLate",
            crossing: { order: "none", path: "aimMissed" },
        });
    });
});

describe("same-element-ours-first", () => {
    it("holds the peer, which writes blind, and lets it through only after our name is in the document", async () => {
        const chain = editingChain();
        chain.onPress = (key) => {
            if (key === "Enter") chain.commitLocal(renameIn(chain.room, ours, "Ours 0"));
        };
        let documentAtResume: string | null = null;
        chain.onResume = (peerText) => {
            documentAtResume = nameIn(chain.document?.text ?? "", ours);
            return renameIn(peerText, ours, "Ours 0Peer 0");
        };
        const [verdict] = await runOn(chain, [{ scenario: new SameElementOursFirst(), tries: 1 }]);
        expect(chain.events.slice(0, 5)).toEqual([
            "Control+A",
            "hold",
            "peer write (held)",
            "Enter",
            "local write",
        ]);
        expect(chain.events[5]).toBe("resume");
        expect(documentAtResume).toBe("Ours 0");
        expect(verdict.sameElement).toMatchObject({
            aim: "roomCrossing",
            crossing: { order: "oursFirst", path: "roomCrossing" },
            winners: { room: "mixed", document: "mixed", canvas: "mixed" },
            roomName: "Ours 0Peer 0",
            verdict: "mixed",
        });
        expect(verdict.local).toBe("kept");
    });

    it("moves the band's fire delay by which rename landed first", async () => {
        const chain = editingChain();
        chain.onPress = (key) => {
            if (key === "Enter")
                chain.commitLocal(renameIn(chain.room, ours, chain.panelValue ?? ""));
        };
        const verdicts = await runOn(chain, [{ scenario: new SameElementOursFirst(), tries: 4 }]);
        const band = verdicts.filter(({ sameElement }) => sameElement?.aim === "vsCodeBand");
        expect(band.map(({ sameElement }) => sameElement?.aimDelayMs)).toEqual([0, -4]);
    }, 20_000);

    it("drops a name the editor does not show, so the follow-up drag cannot commit it", async () => {
        const chain = editingChain();
        chain.labelEditorOpen = false;
        const [verdict] = await runOn(chain, [{ scenario: new SameElementOursFirst(), tries: 1 }]);
        expect(chain.events).toContain("Escape");
        expect(chain.events).not.toContain("Enter");
        expect(verdict.local).toBe("notMade");
    });
});
