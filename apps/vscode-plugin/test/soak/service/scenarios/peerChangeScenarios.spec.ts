import { describe, expect, it } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../../scripts/perf/largeBpmnModel.mjs";
import { nameIn, renameIn, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import { FIXTURE_PROFILES } from "../../domain/fixtureCatalog";
import { FakeChain, moved, runOn } from "../testing/FakeChain";
import { DragAcrossPeer } from "./dragAcrossPeer";
import { LabelTyping } from "./labelTyping";
import { PanelTyping } from "./panelTyping";
import { SaveLargeChange } from "./save";

const LARGE = generateLargeC7Model(largeModelPresets[500]).xml;
const large = { text: LARGE, elements: FIXTURE_PROFILES["large-500"].elements };
const { ours, peers } = large.elements;

function largeChain(): FakeChain {
    const chain = new FakeChain();
    chain.room = LARGE;
    return chain;
}

describe("the peer-change scenarios", () => {
    it("act on the fixture's own elements and time the peer's change", async () => {
        const chain = largeChain();
        chain.onType = (text) => chain.write(renameIn(chain.room, ours, text));
        chain.onPress = (key) => {
            if (key === "Enter") chain.write(renameIn(chain.room, ours, chain.panelValue ?? ""));
        };
        const [verdict] = await runOn(chain, [{ scenario: new LabelTyping(), tries: 1 }], large);
        expect(verdict).toMatchObject({ peer: "kept", peerShown: "shown", peerShownMs: 40 });
        expect(nameIn(chain.room, peers)).toBe("Label peer 0");
    });

    it("counts a change never drawn as not shown, with a finding", async () => {
        const chain = largeChain();
        chain.peerShownDelayMs = null;
        const [verdict] = await runOn(chain, [{ scenario: new DragAcrossPeer(), tries: 1 }], large);
        expect(verdict).toMatchObject({ peerShown: "notShown", peerShownMs: null });
        expect(verdict.findings).toContain(
            "the peer's change was not drawn while the drag was held",
        );
    });

    it.each([
        ["the whole delta", 1, "asDragged"],
        ["the delta at the zoom the canvas reports", 0.5, "partial"],
    ] as const)("judges a held drag's drop: %s", async (_name, scale, expected) => {
        const chain = largeChain();
        chain.scale = scale;
        const [verdict] = await runOn(chain, [{ scenario: new DragAcrossPeer(), tries: 1 }], large);
        expect(verdict).toMatchObject({ local: "kept", dragDelta: expected });
    });

    it("tells a drop that restarted midway", async () => {
        const chain = largeChain();
        const release = chain.release.bind(chain);
        chain.release = async () => {
            const before = shapeBoundsIn(chain.room, ours);
            await release();
            const after = shapeBoundsIn(chain.room, ours);
            if (before && after) chain.write(moved(chain.room, ours, 0, (before.y - after.y) / 2));
        };
        const [verdict] = await runOn(chain, [{ scenario: new DragAcrossPeer(), tries: 1 }], large);
        expect(verdict.dragDelta).toBe("partial");
    });

    it.each([
        ["commits after the peer's change was drawn", "later", "crossed"],
        ["committed with the last key", "atOnce", "committedBeforePeer"],
    ] as const)("tells whether the panel %s crossed it", async (_name, commit, crossing) => {
        const chain = largeChain();
        chain.onType = (text) => {
            const commitTyped = () => chain.write(renameIn(chain.room, ours, text));
            if (commit === "atOnce") commitTyped();
            else setTimeout(commitTyped, 60);
        };
        const [verdict] = await runOn(chain, [{ scenario: new PanelTyping(), tries: 1 }], large);
        expect(verdict).toMatchObject({ local: "kept", peer: "kept", panelCrossing: crossing });
    });

    it("writes the large-model save's change across the whole text and waits for its label", async () => {
        const chain = largeChain();
        const [verdict] = await runOn(
            chain,
            [{ scenario: new SaveLargeChange(), tries: 1 }],
            large,
        );
        expect(verdict).toMatchObject({ peer: "kept", local: "kept", peerShown: "shown" });
        expect(nameIn(chain.room, "start_0")).toBe("Large 0 x");
    });
});
