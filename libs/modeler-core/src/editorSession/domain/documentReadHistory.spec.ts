import { describe, expect, it } from "vitest";

import { DocumentReadHistory } from "./documentReadHistory";

describe("DocumentReadHistory", () => {
    it.each<{ seen: string[]; blankIsNewFile: boolean }>([
        { seen: [], blankIsNewFile: true },
        { seen: [""], blankIsNewFile: true },
        { seen: ["", " \n\t"], blankIsNewFile: true },
        { seen: ["<definitions/>"], blankIsNewFile: false },
        { seen: ["", "<definitions/>"], blankIsNewFile: false },
        { seen: ["<definitions/>", ""], blankIsNewFile: false },
        { seen: ["{}", "\n"], blankIsNewFile: false },
    ])(
        "after seeing $seen, a blank document is a new file: $blankIsNewFile",
        ({ seen, blankIsNewFile }) => {
            const history = new DocumentReadHistory();

            seen.forEach((content) => history.recordContent(content));

            expect(history.blankIsNewFile()).toBe(blankIsNewFile);
        },
    );
});
