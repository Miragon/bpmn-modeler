import { contrastRatio } from "../../../../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

export type LintIssueListMode = "light" | "dark" | "high-contrast";

/** The markup bpmn-js-bpmnlint renders for one element's issues, a rule with documentation linked. */
const ISSUE_LIST = `
    <div class="bjs-container bio-theme-parent">
        <div class="djs-container djs-parent bio-theme-parent bpmnlint-active">
            <div class="bjsl-overlay">
                <div class="bjsl-dropdown open">
                    <div class="bjsl-dropdown-content">
                        <div class="bjsl-issues">
                            <ul>
                                <li class="warning" data-rule="label-placement">
                                    <span class="icon"></span>
                                    <span class="message">Label overlaps element</span>
                                    <span class="rule">(label-placement)</span>
                                </li>
                                <li class="warning" data-rule="label-required">
                                    <span class="icon"></span>
                                    <span class="message">Element is missing label/name</span>
                                    <span class="rule">(<a href="#label-required" target="_blank">label-required</a>)</span>
                                </li>
                            </ul>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>`;

/** Mounts the issue list in a themed instance; the caller removes the returned instance. */
export function mountLintIssueList(mode: LintIssueListMode): HTMLElement {
    const instance = document.createElement("div");
    instance.setAttribute("data-bpmn-theme", mode === "light" ? "light" : "dark");
    if (mode === "high-contrast") {
        instance.setAttribute("data-bpmn-contrast", "high");
    }
    instance.innerHTML = ISSUE_LIST;
    document.body.append(instance);
    return instance;
}

/** Each message and rule, linked or not, with its contrast on the list's surface. */
export function issueTextContrasts(
    instance: HTMLElement,
): readonly { part: string; ratio: number }[] {
    const issues = instance.querySelector<HTMLElement>(".bjsl-issues")!;
    const surface = getComputedStyle(issues).backgroundColor;
    return [...issues.querySelectorAll(".message, .rule, .rule a")].map((part) => ({
        part: part.outerHTML,
        ratio: contrastRatio(getComputedStyle(part).color, surface),
    }));
}
