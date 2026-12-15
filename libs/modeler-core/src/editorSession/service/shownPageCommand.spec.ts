import { describe, expect, it } from "vitest";

import { createTestHost } from "../../testing";
import { FOCUS_BPMN_DIAGRAM_MESSAGE, FOCUS_MODELER_MESSAGE } from "../domain/CommandTarget";
import { runOnShownPage } from "./shownPageCommand";

describe("runOnShownPage", () => {
    it("shows the given hint and runs nothing on a diagram whose page is kept hidden", async () => {
        const host = createTestHost();
        const editor = host.openEditor("/work/diagram.bpmn");
        editor.hidePage({ keep: true });
        const ran: string[] = [];

        await runOnShownPage(
            host.store,
            host.notifier,
            async (editorId) => {
                ran.push(editorId);
            },
            FOCUS_MODELER_MESSAGE,
        );

        expect({ ran, infos: host.notifier.infos }).toEqual({
            ran: [],
            infos: [FOCUS_MODELER_MESSAGE],
        });
    });

    it("hands the shown target to the action in the same tick", () => {
        const host = createTestHost();
        const editor = host.openEditor("/work/diagram.bpmn");
        const ran: string[] = [];

        void runOnShownPage(host.store, host.notifier, async (editorId) => {
            ran.push(editorId);
        });

        expect(ran).toEqual([editor.id]);
    });

    it("logs a failed action and answers it with the hint", async () => {
        const host = createTestHost();
        host.openEditor("/work/diagram.bpmn");
        const failure = new Error("Webview disposed");

        await runOnShownPage(host.store, host.notifier, () => Promise.reject(failure));

        expect(host.notifier.loggedErrors).toEqual([failure]);
        expect(host.notifier.infos).toEqual([FOCUS_BPMN_DIAGRAM_MESSAGE]);
    });
});
