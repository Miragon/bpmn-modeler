import { describe, expect, it } from "vitest";

import { nameIn } from "../../domain/bpmnTextFacts";
import { FIXTURE_PROFILES } from "../../domain/fixtureCatalog";
import { withoutElement } from "../testing/deletedElement";
import { FakeChain, runOn } from "../testing/FakeChain";
import { WideEdit } from "./wideEdit";

const { clashing, deleted, neighbour, primer } = FIXTURE_PROFILES.order.wideEdit;

/** The host merges the deletion that does not clash, and tells of the other. */
function mergingChain({ tells = true } = {}): FakeChain {
    const chain = new FakeChain();
    chain.recordsChanges = true;
    chain.onPress = (key) => {
        if (key !== "Delete") return;
        chain.commitLocal(withoutElement(chain.room, deleted));
        if (!tells) return;
        chain.shownNotices.push({
            at: Date.now(),
            text: 'Your last edit of "Order shipped" in order.bpmn was discarded: the file changed at the same time.',
        });
    };
    return chain;
}

const run = async (chain: FakeChain) => {
    const [verdict] = await runOn(chain, [{ scenario: new WideEdit(), tries: 1 }]);
    return verdict;
};

describe("wide-edit", () => {
    it("deletes both selected elements once the document holds the peer's renames", async () => {
        const chain = mergingChain();

        const verdict = await run(chain);

        expect(chain.events.slice(0, 5)).toEqual([
            `select ${clashing}, ${deleted}`,
            "peer write",
            "peer write",
            "Delete",
            "local write",
        ]);
        expect([clashing, neighbour, primer].map((id) => nameIn(chain.room, id))).toEqual([
            "Peer 0",
            "Near 0",
            "Primer 0",
        ]);
        expect(verdict).toMatchObject({ local: "kept", peer: "kept", findings: [] });
    });

    it("finds a dropped deletion no notice told of", async () => {
        const verdict = await run(mergingChain({ tells: false }));

        expect(verdict.findings).toEqual(["the dropped deletion showed no notice"]);
    }, 10_000);

    it("counts a key that deleted nothing as no edit", async () => {
        const chain = new FakeChain();

        const verdict = await run(chain);

        expect(verdict).toMatchObject({ local: "notMade", findings: [] });
    });

    it("finds a crossing that was none, as the peer's renames came too late", async () => {
        const chain = mergingChain();
        chain.onWrite = (text) => text.replace("Peer 0", "Order shipped");

        const verdict = await run(chain);

        expect(verdict.findings).toEqual([
            "the peer's renames did not reach VS Code before Delete",
        ]);
    });

    it("presses nothing where the primer was not shown", async () => {
        const chain = mergingChain();
        chain.peerShownDelayMs = null;

        const verdict = await run(chain);

        expect(chain.events).not.toContain("Delete");
        expect(verdict).toMatchObject({
            local: "none",
            findings: ["the primer change was not shown, so nothing was deleted"],
        });
    });
});
