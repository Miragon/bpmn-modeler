import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import type { DeploymentSidebarCommand } from "@miragon/bpmn-modeler-shared";

import type { DeploymentHost, WebviewState } from "../port/deploymentHost";
import { bootstrap } from "./bootstrap";

const host: DeploymentHost = {
    getState: () => undefined,
    setState: (_state: WebviewState) => undefined,
    updateState: (_state: Partial<WebviewState>) => undefined,
    postMessage: (_message: DeploymentSidebarCommand) => undefined,
};

let stopWatchingWindow = () => {};

/** The history chords that reach the window, where VS Code's and Theia's webview forwards them to the workbench. */
function historyKeysAtWindow(): string[] {
    const reached: string[] = [];
    const listener = (event: KeyboardEvent) => {
        if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) {
            reached.push(event.key);
        }
    };
    window.addEventListener("keydown", listener);
    stopWatchingWindow = () => window.removeEventListener("keydown", listener);
    return reached;
}

function field(id: string): HTMLInputElement {
    const input = document.getElementById(id);
    if (!(input instanceof HTMLInputElement)) throw new Error(`No field #${id}`);
    return input;
}

async function typeInto(input: HTMLInputElement, text: string): Promise<void> {
    await userEvent.click(input);
    await userEvent.keyboard(text);
}

beforeAll(() => {
    document.body.innerHTML = '<div id="app"></div>';
    bootstrap(host);
});

afterEach(() => {
    stopWatchingWindow();
    for (const input of document.querySelectorAll("input")) input.value = "";
});

describe("the Deploy view's text fields", () => {
    it("undo and redo their own typing and keep the keys from the host", async () => {
        const deploymentName = field("deployment-name");
        await typeInto(deploymentName, "order");
        const reachedWindow = historyKeysAtWindow();

        await userEvent.keyboard("{Control>}z{/Control}");
        expect(deploymentName.value).toBe("");

        await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
        expect(deploymentName.value).toBe("order");

        await userEvent.keyboard("{Control>}z{/Control}");
        await userEvent.keyboard("{Control>}y{/Control}");
        expect(deploymentName.value).toBe("order");

        expect(reachedWindow).toEqual([]);
    });

    it("leave the keys outside a text field to the host, as before", async () => {
        const reachedWindow = historyKeysAtWindow();
        const tab = document.querySelector<HTMLButtonElement>(".tab-btn");
        if (tab === null) throw new Error("No tab button");
        await userEvent.click(tab);

        await userEvent.keyboard("{Control>}z{/Control}");

        expect(reachedWindow).toEqual(["z"]);
    });
});
