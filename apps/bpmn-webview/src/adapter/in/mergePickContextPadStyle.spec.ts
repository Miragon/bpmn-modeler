import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// Not `new URL("./…", import.meta.url)`: Vite turns that into a served asset URL.
const sheet = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "mergePickContextPad.css"),
    "utf8",
);

describe("the merge pick pad entry", () => {
    it("rings its focus in the instance's focus role, not a brand colour", () => {
        expect(sheet).toMatch(/:focus-visible \{[^}]*outline: 2px solid var\(--modeler-focus\);/);
        expect(sheet).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    });
});
