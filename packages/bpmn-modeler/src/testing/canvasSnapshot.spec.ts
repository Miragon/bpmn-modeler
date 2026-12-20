import { describe, expect, it } from "vitest";

import { withoutIds } from "./canvasSnapshot";

const SVG = "http://www.w3.org/2000/svg";

function visual(markup: string): Element {
    const group = document.createElementNS(SVG, "g");
    group.innerHTML = markup;
    return group;
}

describe("the oracle's withoutIds", () => {
    it("gives two drawings that differ only in their ids the same markup", () => {
        const drawing = (id: string) =>
            visual(`<marker id="${id}"></marker><path marker-end="url(#${id})"></path>`);

        expect(withoutIds(drawing("marker-x"))).toBe(withoutIds(drawing("marker-y")));
    });

    it("leaves a reference to an id that only starts like a defined one", () => {
        expect(
            withoutIds(
                visual('<marker id="marker-1"></marker><path marker-end="url(#marker-12)"></path>'),
            ),
        ).toContain("url(#marker-12)");
    });

    it("leaves the drawing it reads as it was", () => {
        const drawing = visual('<marker id="marker-1"></marker>');

        withoutIds(drawing);

        expect(drawing.innerHTML).toBe('<marker id="marker-1"></marker>');
    });
});
