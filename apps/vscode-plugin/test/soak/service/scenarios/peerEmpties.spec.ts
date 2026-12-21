import { describe, expect, it } from "vitest";

import { FakeChain, moved, runOn } from "../testing/FakeChain";
import { PeerEmpties } from "./peerEmpties";

const REFUSED =
    'An edit of "Ship order" in order.bpmn was not applied: the editor cannot read the file\'s current content, so the diagram is read-only until it can.';

/** An editor whose banner covers the task until the canvas is revealed again, and which refuses the drag. */
function emptiedChain(): FakeChain {
    const chain = new FakeChain();
    let clearOfBanner = false;
    chain.readOnlyBanner = async () => (chain.room === "" ? "This file is empty right now." : null);
    chain.reveal = async () => {
        clearOfBanner = chain.room === "";
    };
    chain.onDrag = async (elementId, dx, dy) => {
        if (chain.room !== "") {
            chain.write(moved(chain.room, elementId, dx, dy));
            return { made: true };
        }
        if (!clearOfBanner) throw new Error(`the press point on ${elementId} reaches span.`);
        chain.shownNotices.push({ at: chain.now(), text: REFUSED });
        return { made: false };
    };
    return chain;
}

const play = (chain: FakeChain) => runOn(chain, [{ scenario: new PeerEmpties(), tries: 2 }]);

describe("peer-empties", () => {
    it("moves the task clear of the banner, so the drag is tried, refused and told", async () => {
        for (const verdict of await play(emptiedChain())) {
            expect(verdict).toMatchObject({ harnessError: null, peer: "kept", findings: [] });
        }
    });

    it("reports a drag nobody was told about", async () => {
        const chain = emptiedChain();
        chain.notices = async () => [];
        const [verdict] = await play(chain);
        expect(verdict.findings).toEqual(["no notice told that the drag was refused"]);
    });

    it("reports a drag that reached the emptied room", async () => {
        const chain = emptiedChain();
        const refuse = chain.onDrag;
        chain.onDrag = async (elementId, dx, dy) => {
            const emptied = chain.room === "";
            const result = await refuse!(elementId, dx, dy);
            if (emptied) chain.write("<edited />");
            return result;
        };
        const [verdict] = await play(chain);
        expect(verdict.findings).toEqual(["a drag on the emptied document reached the room"]);
    });
});
