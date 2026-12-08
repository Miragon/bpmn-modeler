import { HOST_UPDATE_DEBOUNCE_MS, SYNC_DEBOUNCE_MS } from "@miragon/bpmn-modeler-editor-chrome";
import { PANEL_INPUT_DEBOUNCE_MS } from "@miragon/bpmn-modeler-properties-panel/debounceInput/flushableDebounceInput";
import { vi } from "vitest";

import type { WebviewUnderTest } from "./webviewUnderTest";

// The webview restores the viewbox and selection, and the panel renders, in the tasks after an import.
const SETTLE_MS = 50;

/** Past the page's sync debounce after the last edit, with room for the export and its message. */
export const SYNC_QUIET_MS = SYNC_DEBOUNCE_MS + 700;

/** `vi.waitFor` options for the sync the page posts after an edit. */
export const SYNC_WAIT = { timeout: SYNC_QUIET_MS + 500, interval: 20 };

/** As {@link SYNC_WAIT}, after the panel applied typed input once its input debounce passed. */
export const PANEL_SYNC_WAIT = {
    timeout: SYNC_WAIT.timeout + PANEL_INPUT_DEBOUNCE_MS + 400,
    interval: 20,
};

/** The page imports a host push after its import debounce; a small model draws in a few ms. */
export const IMPORT_TIMEOUT_MS = HOST_UPDATE_DEBOUNCE_MS + 2900;

export function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Lets the work queued behind an import or a gesture run. */
export function settle(): Promise<void> {
    return pause(SETTLE_MS);
}

/** Waits until no message is on its way and a debounced sync had its chance to arrive. */
export async function untilSyncsSettle(webview: WebviewUnderTest): Promise<void> {
    const noMessageInFlight = () =>
        vi.waitFor(
            () => {
                if (webview.host.hasMessagesInFlight()) throw new Error("A message is in flight");
            },
            { timeout: 2000, interval: 20 },
        );
    await noMessageInFlight();
    await pause(SYNC_QUIET_MS);
    await noMessageInFlight();
}
