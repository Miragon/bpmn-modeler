// The editor bundle's order: the diff sheet before the theme sheet, so a tie in specificity with the dark
// default paint would hide the markers.
import "./diff.css";
import "./themes.css";

import { describe, expect, it } from "vitest";

import editorSheetOrder from "../../scripts/editorSheetOrder.mjs?raw";

import { contrastRatio } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

import { describeDiffMarkers } from "./__fixtures__/diffMarkerCases";

describe("the editor sheet's order", () => {
    it("loads the diff sheet before the theme sheet, as this spec does", () => {
        expect(editorSheetOrder.indexOf('"./styles/diff.css"')).toBeGreaterThan(-1);
        expect(editorSheetOrder.indexOf('"./styles/diff.css"')).toBeLessThan(
            editorSheetOrder.indexOf('"./styles/themes.css"'),
        );
    });
});

describeDiffMarkers("editor bundle", contrastRatio);
