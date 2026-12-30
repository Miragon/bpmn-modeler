import { describe, expect, it } from "vitest";

import { forcesLoss, isSameElementScenario, limitsOf, MECHANISM_B_BYTES } from "./scenarioCatalog";

const MECHANISM_B_NOT_COVERED =
    /mechanism B of design-iq#522 \(files over 192 KiB\) is not covered/;
const MECHANISMS_NOT_TOLD_APART = /does not tell which of design-iq#522's mechanisms/;
const SMALL = 4_600;
const LARGE = 312_691;

describe("limitsOf", () => {
    it("says save does not cover mechanism B on a small model", () => {
        expect(limitsOf(["save"], SMALL).join("\n")).toMatch(MECHANISM_B_NOT_COVERED);
    });

    it("says on a large model that a failed save is not traced to one mechanism", () => {
        const limits = limitsOf(["panel-typing"], LARGE).join("\n");
        expect(limits).toMatch(MECHANISMS_NOT_TOLD_APART);
        expect(limits).not.toMatch(MECHANISM_B_NOT_COVERED);
    });

    it("names neither on a small model without a save", () => {
        const limits = limitsOf(["panel-typing"], SMALL).join("\n");
        expect(limits).not.toMatch(MECHANISM_B_NOT_COVERED);
        expect(limits).not.toMatch(MECHANISMS_NOT_TOLD_APART);
    });

    it("draws the line at designIQ's 192 KiB", () => {
        expect(MECHANISM_B_BYTES).toBe(192 * 1024);
        expect(limitsOf([], MECHANISM_B_BYTES).join("\n")).not.toMatch(MECHANISMS_NOT_TOLD_APART);
        expect(limitsOf([], MECHANISM_B_BYTES + 1).join("\n")).toMatch(MECHANISMS_NOT_TOLD_APART);
    });
});

describe("panel-list-item-typing", () => {
    it("says which list item field it plays and when it reads the field", () => {
        const limits = limitsOf(["panel-list-item-typing"], SMALL).join("\n");
        expect(limits).toMatch(/C7 input parameter's name field only/);
        expect(limits).toMatch(/read once the chain settled, not at the paint/);
    });
});

describe("the same-element scenarios", () => {
    it.each([
        ["same-element-peer-first", true],
        ["same-element-ours-first", true],
        ["label-typing", false],
        ["wide-edit", false],
    ] as const)("tells %s apart", (name, sameElement) => {
        expect(isSameElementScenario(name)).toBe(sameElement);
    });

    it.each([
        ["same-element-peer-first", true],
        ["same-element-ours-first", false],
        ["label-typing", false],
        ["wide-edit", false],
    ] as const)("tells whether %s forces a loss", (name, forces) => {
        expect(forcesLoss(name)).toBe(forces);
    });

    it("say that same element means the same line, and how each order is aimed", () => {
        const limits = limitsOf(["same-element-peer-first", "same-element-ours-first"], SMALL).join(
            "\n",
        );
        expect(limits).toMatch(/same element = the same line/);
        expect(limits).toMatch(/import throttle/);
        expect(limits).toMatch(/holding the peer's connection/);
        expect(limits).toMatch(/by its id alone is not seen/);
        expect(limits).toMatch(/criterion 3, not counted as a criterion 4 revert/);
        expect(limits).toMatch(/notice timing comes from forced same-line drops/);
    });
});

describe("wide-edit", () => {
    it("says which part it judges and where no wedge is probed", () => {
        const limits = limitsOf(["wide-edit"], SMALL).join("\n");
        expect(limits).toMatch(/dropped on purpose and not counted as lost/);
        expect(limits).toMatch(/no wedge is probed there/);
    });
});
