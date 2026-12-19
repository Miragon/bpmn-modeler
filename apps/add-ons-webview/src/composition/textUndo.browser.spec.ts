import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { AddOnCatalogQuery } from "@miragon/bpmn-modeler-shared";

import { CATALOG } from "../__fixtures__/catalogs";
import { RecordingHost } from "../__fixtures__/recordingHost";
import { bootstrap } from "./bootstrap";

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

function requireElement<T extends Element>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (element === null) throw new Error(`No ${selector}`);
    return element;
}

beforeAll(() => {
    document.body.innerHTML = '<div id="app"></div>';
    bootstrap(new RecordingHost());
    window.dispatchEvent(new MessageEvent("message", { data: new AddOnCatalogQuery(CATALOG) }));
});

afterEach(() => stopWatchingWindow());

describe("the Add-ons view", () => {
    it("undoes and redoes the typing in its search field and keeps the keys from the host", async () => {
        await userEvent.click(requireElement(".av-search-toggle"));
        const search = requireElement<HTMLInputElement>(".ds-search-input");
        await userEvent.click(search);
        // Chromium keeps one undo step per character in this field, which renders the list on each.
        await userEvent.keyboard("re");
        const reachedWindow = historyKeysAtWindow();

        await userEvent.keyboard("{Control>}z{/Control}");
        expect(search.value).toBe("r");

        await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
        expect(search.value).toBe("re");

        await userEvent.keyboard("{Control>}z{/Control}");
        await userEvent.keyboard("{Control>}z{/Control}");
        expect(search.value).toBe("");

        await userEvent.keyboard("{Control>}y{/Control}");
        expect(search.value).toBe("r");

        expect(reachedWindow).toEqual([]);
    });

    it("leaves the keys outside a text field to the host, as before", async () => {
        const reachedWindow = historyKeysAtWindow();
        requireElement<HTMLButtonElement>(".av-search-toggle").focus();

        await userEvent.keyboard("{Control>}z{/Control}");

        expect(reachedWindow).toEqual(["z"]);
    });
});
