// The issue list's text over the neutral roles, in Chromium.
import "../../../styles/themes.css";
import "../../../styles/features/lint.css";

import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
} from "../../../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

type Mode = "light" | "dark" | "high-contrast";

const MODES: readonly Mode[] = ["light", "dark", "high-contrast"];

const mounted: HTMLElement[] = [];

afterEach(() => {
    mounted.splice(0).forEach((element) => element.remove());
});

/** The markup bpmn-js-bpmnlint renders for one element's issues, in a themed canvas container. */
function mountIssueList(mode: Mode): HTMLElement {
    const instance = document.createElement("div");
    instance.setAttribute("data-bpmn-theme", mode === "light" ? "light" : "dark");
    if (mode === "high-contrast") {
        instance.setAttribute("data-bpmn-contrast", "high");
    }
    instance.innerHTML = `
        <div class="bjs-container bio-theme-parent">
            <div class="djs-container djs-parent bio-theme-parent bpmnlint-active">
                <div class="bjsl-overlay">
                    <div class="bjsl-dropdown open">
                        <div class="bjsl-dropdown-content">
                            <div class="bjsl-issues">
                                <ul>
                                    <li class="warning">
                                        <span class="icon"></span>
                                        <a class="message">Label overlaps element</a>
                                        <span class="rule">(@miragon/rules/label-placement)</span>
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;
    document.body.append(instance);
    mounted.push(instance);
    return instance.querySelector<HTMLElement>(".bjsl-issues")!;
}

describe("the lint issue list", () => {
    it.each(MODES)("keeps the message and the rule readable on its surface in %s", (mode) => {
        const issues = mountIssueList(mode);
        const surface = getComputedStyle(issues).backgroundColor;

        for (const part of [".message", ".rule"]) {
            const text = getComputedStyle(issues.querySelector(part)!).color;
            expect(contrastRatio(text, surface), part).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        }
    });
});
