import { describe, expect, it } from "vitest";

import { nameIn, renameIn } from "../../domain/bpmnTextFacts";
import { FakeChain, FIXTURE, moved, runOn } from "../testing/FakeChain";
import { FIXTURE_PROFILES } from "../../domain/fixtureCatalog";
import { UndoAfterPeer } from "./undoAfterPeer";

const { ours: OURS, peers: PEERS } = FIXTURE_PROFILES.order.elements;
const FIXTURE_NAME = nameIn(FIXTURE, PEERS) ?? "";

const OUTSIDE_CHANGE_HINT = "Undo history was reset by a change made outside this editor.";

/** The hint shows at once in the fake chain, so the scenario need not wait for one that never comes. */
const scenario = () => new UndoAfterPeer({ hintWaitMs: 0 });

/**
 * An editor with its own undo stack. `clearedByOutsideChange`: an outside change
 * clears it and the first empty undo tells so, as ours does. `keysLost`: the
 * presses that never reach it, counted from 1.
 */
function chainWithOwnUndoStack({
    clearedByOutsideChange = true,
    keysLost = [] as number[],
} = {}): FakeChain {
    const chain = new FakeChain();
    const writeToRoom = chain.write.bind(chain);
    let ownStack: string[] = [];
    let resetOwed = false;
    let presses = 0;
    chain.write = (text) => {
        if (clearedByOutsideChange) {
            resetOwed ||= ownStack.length > 0;
            ownStack = [];
        }
        return writeToRoom(text);
    };
    chain.drag = async (elementId, dx, dy) => {
        ownStack.push(chain.room);
        writeToRoom(moved(chain.room, elementId, dx, dy));
        return { made: true };
    };
    chain.onPress = (key) => {
        presses += 1;
        if (key !== "Control+Z" || keysLost.includes(presses)) return;
        const previous = ownStack.pop();
        if (previous !== undefined) writeToRoom(previous);
        else if (resetOwed) {
            resetOwed = false;
            chain.undoHint = OUTSIDE_CHANGE_HINT;
        }
    };
    return chain;
}

describe("UndoAfterPeer", () => {
    it("blames Ctrl+Z when it takes back the peer's change the room held before the key", async () => {
        const chain = new FakeChain();
        chain.onPress = (key) => {
            if (key === "Control+Z") chain.write(renameIn(chain.room, PEERS, FIXTURE_NAME));
        };
        const [verdict] = await runOn(chain, [{ scenario: scenario(), tries: 1 }]);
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
        const [verdict] = await runOn(chain, [{ scenario: scenario(), tries: 1 }]);
        expect(verdict).toMatchObject({ undo: "localUndone", peer: "kept" });
    });

    it("tells an own stack the peer's change cleared by the reset hint, and a later own edit Ctrl+Z undoes", async () => {
        const [verdict] = await runOn(chainWithOwnUndoStack(), [
            { scenario: scenario(), tries: 1 },
        ]);
        expect(verdict).toMatchObject({
            undo: "cleared",
            undoAfterOwnEdit: "localUndone",
            peer: "kept",
            findings: [],
        });
    });

    it("tells a first key lost over a kept stack from a cleared one, though the second key undoes our edit", async () => {
        const chain = chainWithOwnUndoStack({ clearedByOutsideChange: false, keysLost: [1] });
        const [verdict] = await runOn(chain, [{ scenario: scenario(), tries: 1 }]);
        expect(verdict).toMatchObject({
            undo: "lost",
            undoAfterOwnEdit: "localUndone",
            peer: "kept",
        });
    });

    it("tells a key that never arrived: no reset hint, and Ctrl+Z undoes our own edit neither", async () => {
        const [verdict] = await runOn(new FakeChain(), [{ scenario: scenario(), tries: 1 }]);
        expect(verdict).toMatchObject({ undo: "lost", undoAfterOwnEdit: "nothing" });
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
        const [verdict] = await runOn(chain, [{ scenario: scenario(), tries: 1 }]);
        expect(verdict).toMatchObject({
            undo: "lost",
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
        const [verdict] = await runOn(chain, [{ scenario: scenario(), tries: 1 }]);
        expect(verdict.undoAfterOwnEdit).toBe("localNotInRoom");
    });

    it("does not blame Ctrl+Z for a peer change that was gone before the key", async () => {
        const chain = new FakeChain();
        chain.onWrite = (text) => renameIn(text, PEERS, FIXTURE_NAME);
        const [verdict] = await runOn(chain, [{ scenario: scenario(), tries: 1 }]);
        expect(verdict.undo).toBe("lost");
        expect(verdict.peer).toBe("reverted");
        expect(verdict.findings).toContain("the peer's change was not in the room before Ctrl+Z");
    });
});
