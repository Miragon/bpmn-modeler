import { describe, expect, it } from "vitest";

import {
    HOLDS_NOTHING,
    type HeldElements,
    holdsElements,
    holdsHeldPropertiesOf,
    patchSparesHeldInput,
} from "./heldInputAcrossPatch";

const UNKNOWN: HeldElements = { kind: "unknown" };

describe("patchSparesHeldInput", () => {
    it.each<{
        name: string;
        touched: string[];
        holdings?: string[];
        held: HeldElements[];
        spares: boolean;
    }>([
        { name: "no input held", touched: ["Task_1"], held: [], spares: true },
        {
            name: "input that holds nothing",
            touched: ["Task_1"],
            held: [HOLDS_NOTHING],
            spares: true,
        },
        {
            name: "input on other elements",
            touched: ["Task_1", "Flow_1"],
            held: [holdsElements(["Task_2"]), holdsElements(["Gateway_1", "Task_3"])],
            spares: true,
        },
        {
            name: "input on a touched element",
            touched: ["Task_1"],
            held: [holdsElements(["Task_2"]), holdsElements(["Task_3", "Task_1"])],
            spares: false,
        },
        {
            name: "input whose elements are unknown",
            touched: ["Task_1"],
            held: [UNKNOWN],
            spares: false,
        },
        {
            name: "unknown input when the patch touches nothing",
            touched: [],
            held: [UNKNOWN],
            spares: false,
        },
        {
            name: "input on what an element holds when the patch renames it",
            touched: ["Task_1"],
            held: [holdsHeldPropertiesOf(["Task_1"])],
            spares: true,
        },
        {
            name: "input on what an element holds when the patch changes what it holds",
            touched: ["Task_1"],
            holdings: ["Task_1"],
            held: [holdsHeldPropertiesOf(["Task_1"])],
            spares: false,
        },
        {
            name: "input on what one element holds when the patch changes what another holds",
            touched: ["Task_2"],
            holdings: ["Task_2"],
            held: [holdsHeldPropertiesOf(["Task_1"])],
            spares: true,
        },
    ])("spares $name: $spares", ({ touched, holdings = [], held, spares }) => {
        expect(
            patchSparesHeldInput({ ids: new Set(touched), holdingIds: new Set(holdings) }, held),
        ).toBe(spares);
    });
});
