import { describe, expect, it } from "vitest";

import {
    HOLDS_NOTHING,
    type HeldElements,
    holdsElements,
    holdsHeldPropertiesOf,
    patchSparesHeldInput,
} from "./heldInputAcrossPatch";

const UNKNOWN: HeldElements = { kind: "unknown" };
const task = { id: "Task_1" };
const other = { id: "Task_2" };

describe("patchSparesHeldInput", () => {
    it.each<{
        name: string;
        touched: string[];
        holdings?: string[];
        dropped?: object[];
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
        {
            name: "input that remembers another element the patch drops",
            touched: ["Task_1"],
            dropped: [task],
            held: [holdsElements(["Flow_1"], [other, task])],
            spares: false,
        },
        {
            name: "input that remembers another element the patch only touches",
            touched: ["Task_1"],
            dropped: [other],
            held: [holdsElements(["Flow_1"], [task])],
            spares: true,
        },
        {
            name: "input that acts on nothing but remembers an element the patch drops",
            touched: ["Task_1"],
            dropped: [task],
            held: [holdsElements([], [task])],
            spares: false,
        },
    ])("spares $name: $spares", ({ touched, holdings = [], dropped = [], held, spares }) => {
        const patch = {
            ids: new Set(touched),
            holdingIds: new Set(holdings),
            drops: (element: unknown) => dropped.includes(element as object),
        };
        expect(patchSparesHeldInput(patch, held)).toBe(spares);
    });
});
