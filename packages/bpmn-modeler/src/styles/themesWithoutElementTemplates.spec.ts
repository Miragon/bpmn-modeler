import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

const requireFromPackage = createRequire(__filename);

const ELEMENT_TEMPLATE_SHEETS = [
    requireFromPackage.resolve("bpmn-js-element-templates/dist/assets/element-templates.css"),
    join(__dirname, "dark-theme/element-template-chooser.css"),
];

function resolveImport(specifier: string, importer: string): string {
    const relative = join(dirname(importer), specifier);
    return existsSync(relative) ? relative : requireFromPackage.resolve(specifier);
}

/** The sheets that hold rules, in the order postcss-import inlines them: each once, before its importer. */
function sheetsWithRules(sheet: string, seen = new Set<string>()): string[] {
    seen.add(sheet);
    const source = readFileSync(sheet, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const imports = [...source.matchAll(/@import\s+"([^"]+)";/g)].map(([, specifier]) =>
        resolveImport(specifier, sheet),
    );
    const sheets: string[] = [];
    for (const imported of imports) {
        if (!seen.has(imported)) sheets.push(...sheetsWithRules(imported, seen));
    }
    const ownRules = source.replace(/@import\s+"[^"]+";/g, "").trim();
    return ownRules ? [...sheets, sheet] : sheets;
}

describe("themesWithoutElementTemplates.css", () => {
    const themes = sheetsWithRules(join(__dirname, "themes.css"));

    it("is themes.css without the element-template sheets", () => {
        expect(sheetsWithRules(join(__dirname, "themesWithoutElementTemplates.css"))).toEqual(
            themes.filter((sheet) => !ELEMENT_TEMPLATE_SHEETS.includes(sheet)),
        );
    });

    it("leaves out sheets that themes.css still holds", () => {
        expect(themes).toEqual(expect.arrayContaining(ELEMENT_TEMPLATE_SHEETS));
    });
});
