import { createRequire } from "node:module";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { sheetsWithRules } from "../../scripts/sheetsWithRules.mjs";

const requireFromPackage = createRequire(__filename);

const ELEMENT_TEMPLATE_SHEETS = [
    requireFromPackage.resolve("bpmn-js-element-templates/dist/assets/element-templates.css"),
    join(__dirname, "dark-theme/element-template-chooser.css"),
];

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
