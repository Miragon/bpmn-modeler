import { describe, expect, it } from "vitest";

import { nameIn, renameIn } from "../../domain/bpmnTextFacts";
import { FakeChain, FIXTURE, runOn } from "../testing/FakeChain";
import { PEERS } from "./fixtureElements";
import { UndoAfterPeer } from "./undoAfterPeer";

const FIXTURE_NAME = nameIn(FIXTURE, PEERS) ?? "";

describe("UndoAfterPeer", () => {
    it("blames Ctrl+Z when it takes back the peer's change the room held before the key", async () => {
        const chain = new FakeChain();
        chain.onPress = (key) => {
            if (key === "Control+Z") chain.write(renameIn(chain.room, PEERS, FIXTURE_NAME));
        };
        const [verdict] = await runOn(chain, [{ scenario: new UndoAfterPeer(), tries: 1 }]);
        expect(verdict).toMatchObject({ undo: "peerReverted", peer: "reverted", findings: [] });
    });

    it("tells our drag undone apart from the peer's change", async () => {
        const chain = new FakeChain();
        let beforeDrag = "";
        chain.onDrag = async (elementId, dx, dy) => {
            beforeDrag = chain.room;
            chain.onDrag = null;
            return chain.drag(elementId, dx, dy);
        };
        chain.onPress = (key) => {
            if (key === "Control+Z") {
                chain.write(renameIn(beforeDrag, PEERS, nameIn(chain.room, PEERS) ?? ""));
            }
        };
        const [verdict] = await runOn(chain, [{ scenario: new UndoAfterPeer(), tries: 1 }]);
        expect(verdict).toMatchObject({ undo: "localUndone", peer: "kept" });
    });

    it("does not blame Ctrl+Z for a peer change that was gone before the key", async () => {
        const chain = new FakeChain();
        chain.onWrite = (text) => renameIn(text, PEERS, FIXTURE_NAME);
        const [verdict] = await runOn(chain, [{ scenario: new UndoAfterPeer(), tries: 1 }]);
        expect(verdict.undo).toBe("nothing");
        expect(verdict.peer).toBe("reverted");
        expect(verdict.findings).toContain("the peer's change was not in the room before Ctrl+Z");
    });
});
