import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (sheet: string) => readFileSync(join(__dirname, sheet), "utf8");

function themeImportsOf(sheet: string): string[] {
    return [...read(sheet).matchAll(/@import\s+"[^"]*\/theme\/(\w+(?:\.\w+)?\.css)";/g)].map(
        ([, file]) => file,
    );
}

// The legacy builds strip the theme scope, so a role block for dark reaching the light sheet would
// land on :root and win there.
describe("theme roles in the legacy sheets", () => {
    it("give the light sheet the light roles only, and the library mappings", () => {
        expect(themeImportsOf("light-theme/index.css")).toEqual([
            "modelerRoles.light.css",
            "libraryFonts.css",
            "libraryCanvas.css",
        ]);
    });

    it("give every dark sheet the dark roles after the light ones, and the library mappings", () => {
        expect(themeImportsOf("dark-theme/colors.css")).toEqual([
            "modelerRoles.light.css",
            "libraryFonts.css",
            "libraryCanvas.css",
            "modelerRoles.dark.css",
        ]);
    });
});

// The canvas sets itself apart from the IDE: the host picks the mode and contrast, never a colour.
describe("the DRD canvas's dark sheets", () => {
    it.each(["dark-theme/colors.css", "dark-theme/diagram-js.css", "dark-theme/simulation.css"])(
        "read no colour of the IDE's in %s",
        (sheet) => {
            expect(read(sheet)).not.toMatch(/--vscode-/);
        },
    );
});
