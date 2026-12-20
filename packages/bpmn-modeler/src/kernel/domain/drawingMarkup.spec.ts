import { describe, expect, it } from "vitest";

import { withoutIds } from "./drawingMarkup";

describe("withoutIds", () => {
    it("numbers the ids a drawing defines in order, and every reference to them", () => {
        expect(withoutIds('<marker id="marker-a1"/><path marker-end="url(#marker-a1)"/>')).toBe(
            '<marker id="#0"/><path marker-end="url(##0)"/>',
        );
    });

    it("gives two drawings that differ only in their ids the same markup", () => {
        const drawing = (id: string) => `<marker id="${id}"/><path marker-end="url(#${id})"/>`;

        expect(withoutIds(drawing("marker-x"))).toBe(withoutIds(drawing("marker-y")));
    });

    it("leaves an id that only starts like a defined one", () => {
        expect(withoutIds('<marker id="marker-1"/><path marker-end="url(#marker-12)"/>')).toBe(
            '<marker id="#0"/><path marker-end="url(#marker-12)"/>',
        );
    });

    it("replaces the longer of two ids where one starts the other", () => {
        expect(
            withoutIds('<marker id="marker-1"/><marker id="marker-12"/><use href="#marker-12"/>'),
        ).toBe('<marker id="#0"/><marker id="#1"/><use href="##1"/>');
    });

    it("leaves markup without ids as it is", () => {
        expect(withoutIds('<rect width="100"/>')).toBe('<rect width="100"/>');
    });

    it("leaves a text that only contains an id", () => {
        expect(withoutIds('<marker id="m.1"/><text>m.12 m.1x</text>')).toBe(
            '<marker id="#0"/><text>m.12 m.1x</text>',
        );
    });
});
