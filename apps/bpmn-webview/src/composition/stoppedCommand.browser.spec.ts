import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterEach, describe, expect, it } from "vitest";

import { pause, SYNC_QUIET_MS } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

interface CommandStack {
    registerHandler(command: string, handler: new () => object): void;
    execute(command: string, context: object): void;
}

/** A handler that fails while it runs, as an add-on's or a template's can. */
class FailingHandler {
    execute(): never {
        throw new Error("no parent");
    }
}

describe("a command that throws on the page", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    it("reports one loss that names the element it ran on, and no failed sync", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host, surface } = webview;
        const commandStack = surface.get<CommandStack>("commandStack");
        commandStack.registerHandler("test.failing", FailingHandler);
        const syncsBefore = host.syncs.length;

        expect(() =>
            commandStack.execute("test.failing", {
                shape: surface.get<ElementRegistry>("elementRegistry").get("Task_ShipOrder"),
            }),
        ).toThrow("no parent");
        await pause(SYNC_QUIET_MS);

        expect({
            lostEdits: host.lostEdits,
            stopped: host.loggedWarnings.filter((line) => line.startsWith("Stopped ")),
            syncs: host.syncs.length - syncsBefore,
            errors: host.loggedErrors,
        }).toEqual({
            lostEdits: [
                {
                    edit: "command",
                    reason: "commandFailed",
                    elementId: "Task_ShipOrder",
                    elementName: "Ship order",
                },
            ],
            stopped: [
                'Stopped the "test.failing" command after it failed: no parent. What it changed before the failure stays in the diagram and is saved with the next edit',
            ],
            syncs: 0,
            errors: [],
        });
    });
});
