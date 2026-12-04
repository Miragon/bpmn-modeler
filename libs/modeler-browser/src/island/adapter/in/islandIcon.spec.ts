import { describe, expect, it } from "vitest";

import { islandIcon } from "./islandIcon";
import { PLAY } from "./lucideIcons";

describe("an island icon", () => {
    it("draws a Lucide node at 16px in the current colour, hidden from assistive technology", () => {
        const icon = islandIcon(PLAY);

        expect(icon.namespaceURI).toBe("http://www.w3.org/2000/svg");
        expect(
            Object.fromEntries(
                ["width", "height", "viewBox", "fill", "stroke", "stroke-width", "aria-hidden"].map(
                    (name) => [name, icon.getAttribute(name)],
                ),
            ),
        ).toEqual({
            "width": "16",
            "height": "16",
            "viewBox": "0 0 24 24",
            "fill": "none",
            "stroke": "currentColor",
            "stroke-width": "2.5",
            "aria-hidden": "true",
        });
        expect(icon.querySelector("path")?.getAttribute("d")).toBe(PLAY[0][1].d);
    });
});
