import { ClipboardQuery } from "@miragon/bpmn-modeler-shared";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Element, Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
    dragElement,
    pagePoint,
    pointer,
    pressWithControl,
    selectElement,
} from "../testing/editorGestures";
import type { EmulatedExtensionHost } from "../testing/emulatedExtensionHost";
import { peerRenames } from "../testing/peerChange";
import { shapePositionIn } from "../testing/peerEdits";
import { settle, SYNC_WAIT, untilSyncsSettle } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * The extension host's clipboard, which the preview's answers leave empty:
 * keeps what the webview copies and answers a paste with it.
 */
function emulateHostClipboard(host: EmulatedExtensionHost): void {
    let clipboard = "";
    const forward = host.postMessage.bind(host);
    host.postMessage = (message) => {
        if (message.type === "SetClipboardCommand") clipboard = message.text;
        if (message.type !== "GetClipboardCommand") {
            forward(message);
            return;
        }
        host.receivedCommands.push(message);
        setTimeout(() =>
            window.dispatchEvent(
                new MessageEvent("message", {
                    data: structuredClone(new ClipboardQuery(clipboard)),
                }),
            ),
        );
    };
}

// An empty spot right of Task_ShipOrder, in diagram coordinates.
const DROP_POINT = { x: 480, y: 350 };

function serviceTasksIn(text: string): number {
    return text.split("<bpmn:serviceTask ").length - 1;
}

/** What became of the paste: drawn, drawn below a root the canvas still shows, in the host's text. */
interface PasteOutcome {
    readonly drawn: number;
    readonly inLiveDiagram: number;
    readonly newInHostText: number;
}

const PASTED_INTO_THE_CHANGED_DIAGRAM: PasteOutcome = {
    drawn: 1,
    inLiveDiagram: 1,
    newInHostText: 1,
};
// The import may end the paste that follows the pointer instead.
const NOT_DRAWN: PasteOutcome = { drawn: 0, inLiveDiagram: 0, newInHostText: 0 };

/** Moves the pointer to the drop point and clicks, which places a pasted element. */
async function placeAtDropPoint(webview: WebviewUnderTest): Promise<void> {
    const drop = pagePoint(webview.surface, DROP_POINT);
    await pointer.moveTo(
        pagePoint(webview.surface, { x: DROP_POINT.x - 10, y: DROP_POINT.y - 10 }),
    );
    await pointer.moveTo(drop);
    await pointer.click(drop);
}

describe("pasting Task_ShipOrder through the host clipboard when a peer changes the document", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    interface PasteInProgress {
        readonly opened: WebviewUnderTest;
        readonly idsBeforePaste: Set<string>;
        readonly serviceTasksBeforePaste: number;
    }

    /** Copies Task_ShipOrder and pastes it; the paste then follows the pointer. */
    async function copyAndPasteShipOrder(): Promise<PasteInProgress> {
        const opened = await WebviewUnderTest.boot(bootstrap);
        webview = opened;
        emulateHostClipboard(opened.host);
        await selectElement("Task_ShipOrder");
        await pressWithControl("c");
        const registry = opened.surface.get<ElementRegistry>("elementRegistry");
        const idsBeforePaste = new Set(registry.getAll().map((element) => element.id));
        const serviceTasksBeforePaste = serviceTasksIn(opened.host.text);
        await pressWithControl("v");
        await settle();
        return { opened, idsBeforePaste, serviceTasksBeforePaste };
    }

    function pasteOutcome(paste: PasteInProgress): PasteOutcome {
        const { opened, idsBeforePaste, serviceTasksBeforePaste } = paste;
        const registry = opened.surface.get<ElementRegistry>("elementRegistry");
        const pasted = registry
            .getAll()
            .filter((element) => !idsBeforePaste.has(element.id)) as Element[];
        return {
            drawn: pasted.length,
            inLiveDiagram: pasted.filter(
                ({ parent }) => !!parent && registry.get(parent.id) === parent,
            ).length,
            newInHostText: serviceTasksIn(opened.host.text) - serviceTasksBeforePaste,
        };
    }

    /** A drag of Task_CheckOrder, as a person makes it after the paste. */
    async function expectLaterDragToReachTheHost(opened: WebviewUnderTest): Promise<void> {
        await dragElement("Task_CheckOrder", { dx: 0, dy: 120 });
        const task = opened.surface.get<ElementRegistry>("elementRegistry").get("Task_CheckOrder");
        const { x, y } = task as Shape;
        expect(y).toBeGreaterThan(160);
        await vi.waitFor(
            () => expect(shapePositionIn(opened.host.text, "Task_CheckOrder")).toEqual({ x, y }),
            SYNC_WAIT,
        );
    }

    async function expectPastedIntoTheChangedDiagramOrNotDrawn(
        paste: PasteInProgress,
    ): Promise<void> {
        expect([PASTED_INTO_THE_CHANGED_DIAGRAM, NOT_DRAWN]).toContainEqual(pasteOutcome(paste));
        expect(paste.opened.host.loggedErrors).toEqual([]);
        await expectLaterDragToReachTheHost(paste.opened);
    }

    it("places a paste in the changed diagram or not at all when the pointer leaves a shape after the change", async () => {
        const paste = await copyAndPasteShipOrder();

        // The pointer still rests on Task_ShipOrder, so its first move out hovers the new root.
        await peerRenames(paste.opened, "Task_CheckOrder", "Verify order");
        await placeAtDropPoint(paste.opened);
        await untilSyncsSettle(paste.opened);

        await expectPastedIntoTheChangedDiagramOrNotDrawn(paste);
    });

    it.fails(
        "places a paste in the changed diagram or not at all when the change lands while it follows the pointer over the canvas",
        async () => {
            const paste = await copyAndPasteShipOrder();
            await pointer.moveTo(pagePoint(paste.opened.surface, { x: 460, y: 330 }));

            await peerRenames(paste.opened, "Task_CheckOrder", "Verify order");
            await placeAtDropPoint(paste.opened);
            await untilSyncsSettle(paste.opened);

            await expectPastedIntoTheChangedDiagramOrNotDrawn(paste);
        },
    );
});
