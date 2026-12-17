import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterEach, describe, expect, it } from "vitest";

import { UNNAMED_PAIRS_XML } from "../__fixtures__/pairModels";
import { bootstrap } from "../composition/bootstrap";
import { bothEditsPlayed, type PlayingModeler, playOrder } from "./bothEditsPlayed";
import { labelBoxesOf } from "./labelBounds";
import { WebviewUnderTest } from "./webviewUnderTest";

interface Shape {
    readonly id: string;
    readonly y: number;
    readonly height: number;
}

interface Modeling {
    moveElements(elements: Shape[], delta: { x: number; y: number }): void;
    updateLabel(element: Shape, label: string): void;
}

describe("playOrder", () => {
    const edit = (kind: string, side: "L" | "P") => ({ kind, side });

    it.each([
        ["move", "move", "P"],
        ["rename", "move", "P"],
        ["move", "waypoint", "P"],
        ["waypoint", "move", "L"],
        ["waypoint", "rename", "P"],
    ])("plays a local %s against a peer's %s with %s first", (local, peer, first) => {
        expect(playOrder(edit(local, "L"), edit(peer, "P"))[0].side).toBe(first);
    });
});

describe("bothEditsPlayed", () => {
    afterEach(() => {
        WebviewUnderTest.disposeLive();
    });

    async function page() {
        const webview = await WebviewUnderTest.boot(bootstrap, { xml: UNNAMED_PAIRS_XML });
        const { surface } = webview;
        const registry = surface.get<ElementRegistry>("elementRegistry");
        return {
            modeler: surface.get<PlayingModeler>("bpmnjs"),
            modeling: surface.get<Modeling>("modeling"),
            shape: (id: string) => registry.get(id) as unknown as Shape,
        };
    }

    it("writes the text one bpmn-js holds after both edits, from the text it starts on", async () => {
        const { modeler, modeling, shape } = await page();
        modeling.updateLabel(shape("EndEvent_2"), "stale");

        const played = await bothEditsPlayed(modeler, UNNAMED_PAIRS_XML, [
            () => modeling.moveElements([shape("EndEvent_2")], { x: 0, y: 80 }),
            () => modeling.updateLabel(shape("EndEvent_2"), "[L]"),
        ]);

        const moved = shape("EndEvent_2");
        expect(played).toContain('name="[L]"');
        expect(played).not.toContain("stale");
        expect(labelBoxesOf(played ?? "").get("EndEvent_2")?.y).toBeGreaterThan(
            moved.y + moved.height,
        );
    });

    it("is undefined where an edit cannot be made on the text it starts on", async () => {
        const { modeler } = await page();

        const played = await bothEditsPlayed(modeler, UNNAMED_PAIRS_XML, [
            () => {
                throw new Error("EndEvent_3 is not on the canvas");
            },
        ]);

        expect(played).toBeUndefined();
    });
});
