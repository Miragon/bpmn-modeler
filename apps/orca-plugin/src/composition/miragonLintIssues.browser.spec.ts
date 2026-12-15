// The Miragon look of the lint issue list, in the order Orca's BPMN editor loads the sheets: the theme
// first, then the package's, checked in Chromium.
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";
import "../../../../packages/bpmn-modeler/src/styles/features/lint.css";

import { afterEach, describe, expect, it } from "vitest";

import { WCAG_AA_NORMAL_TEXT_CONTRAST } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import {
    issueTextContrasts,
    mountLintIssueList,
} from "../../../../packages/bpmn-modeler/src/bpmnlint/adapter/in/__fixtures__/lintIssueList";

const mounted: HTMLElement[] = [];

afterEach(() => {
    mounted.splice(0).forEach((element) => element.remove());
});

describe("the Miragon lint issue list", () => {
    it.each(["light", "dark"] as const)("keeps every message and rule readable in %s", (mode) => {
        const instance = mountLintIssueList(mode);
        mounted.push(instance);

        for (const { part, ratio } of issueTextContrasts(instance)) {
            expect(ratio, part).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        }
    });
});
