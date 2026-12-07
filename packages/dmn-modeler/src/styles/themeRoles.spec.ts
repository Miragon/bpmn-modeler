import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

function importsOf(sheet: string): string[] {
    const source = readFileSync(join(__dirname, sheet), "utf8");
    return [...source.matchAll(/@import\s+"[^"]*\/theme\/(modelerRoles\.\w+\.css)";/g)].map(
        ([, file]) => file,
    );
}

// The legacy builds strip the theme scope, so a role block for dark reaching the light sheet would
// land on :root and win there.
describe("theme roles in the legacy sheets", () => {
    it("give the light sheet the light roles only", () => {
        expect(importsOf("light-theme/index.css")).toEqual(["modelerRoles.light.css"]);
    });

    it("give every dark sheet the dark roles after the light ones", () => {
        expect(importsOf("dark-theme/colors.css")).toEqual([
            "modelerRoles.light.css",
            "modelerRoles.dark.css",
        ]);
    });
});
