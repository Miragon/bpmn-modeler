import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Connection } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    dragElement,
    movePointerInSteps,
    type PagePoint,
    pagePoint,
    pointer,
} from "../testing/editorGestures";
import { peerRenames, undoEntriesOnRemovedElements } from "../testing/peerChange";
import { nameIn, shapePositionIn } from "../testing/peerEdits";
import { untilSyncsSettle } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

// Flow_ToShip bent up through (370,120): two slanted segments carry no segment dragger.
const BENT_FLOW_XML = C7_ORDER_PROCESS_XML.replace(
    '<di:waypoint x="340" y="200" />\n        <di:waypoint x="400" y="200" />',
    '<di:waypoint x="340" y="200" />\n        <di:waypoint x="370" y="120" />\n        <di:waypoint x="400" y="200" />',
);
if (BENT_FLOW_XML === C7_ORDER_PROCESS_XML) {
    throw new Error("The fixture's Flow_ToShip waypoints changed; bend it anew");
}

interface WaypointDrag {
    readonly name: string;
    readonly xml: string;
    /** Where the pointer grabs Flow_ToShip, in diagram coordinates. */
    readonly grab: PagePoint;
}

const WAYPOINT_DRAGS: readonly WaypointDrag[] = [
    { name: "segment move", xml: C7_ORDER_PROCESS_XML, grab: { x: 370, y: 200 } },
    { name: "bendpoint insert", xml: BENT_FLOW_XML, grab: { x: 355, y: 160 } },
    { name: "bendpoint move", xml: BENT_FLOW_XML, grab: { x: 370, y: 120 } },
];

/**
 * Grabs Flow_ToShip with real pointer events and drags 80 px down; a peer
 * renames Task_CheckOrder halfway, and the drag ends on the re-imported diagram.
 * Without `peer`, the same drag with nobody writing.
 */
async function waypointDragAcrossPeerChange(
    webview: WebviewUnderTest,
    grab: PagePoint,
    peer = true,
): Promise<void> {
    const start = pagePoint(webview.surface, grab);
    const halfway = { x: start.x + 5, y: start.y + 40 };
    const end = { x: start.x + 10, y: start.y + 80 };
    // Hovering first draws the flow's bendpoint and segment handles.
    await pointer.moveTo({ x: start.x - 20, y: start.y - 10 });
    await pointer.moveTo(start);
    await pointer.press(start);
    await movePointerInSteps(start, halfway, 5);
    if (peer) await peerRenames(webview, "Task_CheckOrder", "Verify order");
    await movePointerInSteps(halfway, end, 5);
    await pointer.release(end);
}

function flowToShipWaypoints(webview: WebviewUnderTest): string[] {
    const flow = webview.surface.get<ElementRegistry>("elementRegistry").get("Flow_ToShip");
    return (flow as Connection).waypoints.map((point) => `${point.x},${point.y}`);
}

/** Flow_ToShip's waypoints after `drag` with nobody writing, on a webview of its own. */
async function waypointsWithoutPeer(drag: WaypointDrag): Promise<string[]> {
    const alone = await WebviewUnderTest.boot(bootstrap, { xml: drag.xml });
    try {
        await waypointDragAcrossPeerChange(alone, drag.grab, false);
        await untilSyncsSettle(alone);
        return flowToShipWaypoints(alone);
    } finally {
        alone.dispose();
    }
}

describe("a waypoint drag on Flow_ToShip when a peer changes the document", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    // The import ends the drag and the kernel starts it again on the re-imported flow.
    for (const drag of WAYPOINT_DRAGS) {
        it(`carries a ${drag.name} onto the live flow as without the peer and leaves no undo entry on the removed flow`, async () => {
            const expected = await waypointsWithoutPeer(drag);
            const opened = await WebviewUnderTest.boot(bootstrap, { xml: drag.xml });
            webview = opened;

            await waypointDragAcrossPeerChange(opened, drag.grab);
            await untilSyncsSettle(opened);

            expect(undoEntriesOnRemovedElements(opened.surface)).toEqual([]);
            expect(flowToShipWaypoints(opened)).toEqual(expected);
            expect(nameIn(opened.host.text, "Task_CheckOrder")).toBe("Verify order");
        });
    }

    it("keeps syncing later edits after a segment move carried across the peer's change", async () => {
        const opened = await WebviewUnderTest.boot(bootstrap);
        webview = opened;

        await waypointDragAcrossPeerChange(opened, { x: 370, y: 200 });
        await untilSyncsSettle(opened);

        expect(flowToShipWaypoints(opened)).not.toEqual(["340,200", "400,200"]);

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        await untilSyncsSettle(opened);

        expect(shapePositionIn(opened.host.text, "Task_ShipOrder")).toEqual({ x: 400, y: 280 });
        expect(opened.host.syncs.every((sync) => sync.outcome === "accepted")).toBe(true);
        expect(opened.host.loggedErrors).toEqual([]);
    });
});
