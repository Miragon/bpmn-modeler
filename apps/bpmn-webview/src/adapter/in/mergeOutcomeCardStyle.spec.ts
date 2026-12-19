import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// Not `new URL("./…", import.meta.url)`: Vite turns that into a served asset URL.
const sheet = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "mergeOutcomeCard.css"),
    "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of every rule with a selector that starts with `prefix`. */
function declarationsStartingWith(prefix: string): string {
    return [...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .filter(([, selector]) =>
            selector!.split(",").some((part) => part.trim().startsWith(prefix)),
        )
        .map(([, , body]) => body)
        .join("\n");
}

describe("mergeOutcomeCard.css", () => {
    it("keeps the status bar of a refused or notice card in high contrast", () => {
        const highContrast = declarationsStartingWith(
            '[data-bpmn-contrast="high"] .merge-outcome-card',
        );

        expect(highContrast).not.toBe("");
        expect(highContrast).not.toMatch(/(^|\s)border(-left)?(-color)?\s*:/);
    });
});
