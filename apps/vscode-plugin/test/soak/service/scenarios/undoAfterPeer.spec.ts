import { describe, expect, it } from "vitest";

import { nameIn, renameIn } from "../../domain/bpmnTextFacts";
import { FakeChain, FIXTURE, moved, runOn } from "../testing/FakeChain";
import { OURS, PEERS } from "./fixtureElements";
import { UndoAfterPeer } from "./undoAfterPeer";

const FIXTURE_NAME = nameIn(FIXTURE, PEERS) ?? "";

/** An editor whose own undo stack an outside change clears, as ours does. */
function chainWithOwnUndoStack(): FakeChain {
    const chain = new FakeChain();
    const writeToRoom = chain.write.bind(chain);
    let ownStack: string[] = [];
    chain.write = (text) => {
        ownStack = [];
        return writeToRoom(text);
    };
    chain.drag = async (elementId, dx, dy) => {
        ownStack.push(chain.room);
        writeToRoom(moved(chain.room, elementId, dx, dy));
        return { made: true };
    };
    chain.onPress = (key) => {
        const previous = key === "Control+Z" ? ownStack.pop() : undefined;
        if (previous !== undefined) writeToRoom(previous);
    };
    return chain;
}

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

    it("tells an own stack the peer's change cleared by a later own edit Ctrl+Z undoes", async () => {
        const [verdict] = await runOn(chainWithOwnUndoStack(), [
            { scenario: new UndoAfterPeer(), tries: 1 },
        ]);
        expect(verdict).toMatchObject({
            undo: "nothing",
            undoAfterOwnEdit: "localUndone",
            peer: "kept",
            findings: [],
        });
    });

    it("tells a key that never arrived: Ctrl+Z undoes our own edit neither", async () => {
        const [verdict] = await runOn(new FakeChain(), [
            { scenario: new UndoAfterPeer(), tries: 1 },
        ]);
        expect(verdict).toMatchObject({ undo: "nothing", undoAfterOwnEdit: "nothing" });
    });

    it("blames the Ctrl+Z after our own edit when it takes back the peer's change", async () => {
        const chain = new FakeChain();
        let presses = 0;
        chain.onPress = (key) => {
            presses += 1;
            if (key === "Control+Z" && presses === 2) {
                chain.write(renameIn(chain.room, PEERS, FIXTURE_NAME));
            }
        };
        const [verdict] = await runOn(chain, [{ scenario: new UndoAfterPeer(), tries: 1 }]);
        expect(verdict).toMatchObject({
            undo: "nothing",
            undoAfterOwnEdit: "peerReverted",
            peer: "reverted",
        });
    });

    it("does not judge Ctrl+Z on an own edit that never reached the room", async () => {
        const chain = new FakeChain();
        chain.onDrag = async (elementId, dx, dy) => {
            if (elementId === OURS) return { made: false };
            chain.write(moved(chain.room, elementId, dx, dy));
            return { made: true };
        };
        const [verdict] = await runOn(chain, [{ scenario: new UndoAfterPeer(), tries: 1 }]);
        expect(verdict.undoAfterOwnEdit).toBe("localNotInRoom");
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
