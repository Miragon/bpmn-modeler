// The issue list's text over the neutral roles, in Chromium.
import "../../../styles/themes.css";
import "../../../styles/features/lint.css";

import { afterEach, describe, expect, it } from "vitest";

import { WCAG_AA_NORMAL_TEXT_CONTRAST } from "../../../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import {
    issueTextContrasts,
    type LintIssueListMode,
    mountLintIssueList,
} from "./__fixtures__/lintIssueList";

const MODES: readonly LintIssueListMode[] = ["light", "dark", "high-contrast"];

const mounted: HTMLElement[] = [];

afterEach(() => {
    mounted.splice(0).forEach((element) => element.remove());
});

describe("the lint issue list", () => {
    it.each(MODES)("keeps every message and rule readable on its surface in %s", (mode) => {
        const instance = mountLintIssueList(mode);
        mounted.push(instance);

        for (const { part, ratio } of issueTextContrasts(instance)) {
            expect(ratio, part).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        }
    });
});
