import { afterEach, describe, expect, it } from "vitest";

import "./bpmnlint.css";

let bjsContainer: HTMLElement | undefined;

function mountLintChrome(lintStateClass: string, chromeClass: string): HTMLElement {
    bjsContainer = document.createElement("div");
    bjsContainer.className = "bjs-container";
    const djsContainer = document.createElement("div");
    djsContainer.className = `djs-container ${lintStateClass}`;
    const lintChrome = document.createElement("div");
    lintChrome.className = chromeClass;
    djsContainer.appendChild(lintChrome);
    bjsContainer.appendChild(djsContainer);
    document.body.appendChild(bjsContainer);
    return lintChrome;
}

afterEach(() => {
    bjsContainer?.remove();
    bjsContainer = undefined;
});

describe("the lint chip during token simulation", () => {
    it.each(["on", "off"])(
        "gives way while the simulation runs, the chip %s, so its controls stay reachable",
        (state) => {
            const chip = mountLintChrome(
                `bpmnlint-${state === "on" ? "active" : "disabled"}`,
                "lint-chip",
            );
            chip.dataset.state = state;
            expect(getComputedStyle(chip).display).not.toBe("none");

            bjsContainer?.classList.add("simulation");
            expect(getComputedStyle(chip).display).toBe("none");

            bjsContainer?.classList.remove("simulation");
            expect(getComputedStyle(chip).display).not.toBe("none");
        },
    );
});
