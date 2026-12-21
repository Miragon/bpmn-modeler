/**
 * A bend of the order process's last flow that crossed a peer's move of the
 * flow's end event, as the crossing simulation made them (small model, seed
 * 3): the route bpmn-js lays playing the bend and then the move docks the
 * first point again and drops `531,200` as redundant.
 */

import { C7_ORDER_PROCESS_XML } from "./c7-order-process";

export const BENT_FLOW_ID = "Flow_ToEnd";

const BASE_END_Y = 122;
const MOVED_END_Y = 82;

function orderProcess(endY: number, route: string): string {
    const waypoints = route
        .split(" ")
        .map((point) => point.split(","))
        .map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />\n`)
        .join("");
    return C7_ORDER_PROCESS_XML.replace(
        '<dc:Bounds x="562" y="182" width="36" height="36" />',
        `<dc:Bounds x="562" y="${endY}" width="36" height="36" />`,
    )
        .replace('<dc:Bounds x="546" y="225"', `<dc:Bounds x="546" y="${endY + 43}"`)
        .replace(
            '        <di:waypoint x="500" y="200" />\n        <di:waypoint x="562" y="200" />\n',
            waypoints,
        );
}

export const BEND_X_MOVE = {
    base: orderProcess(BASE_END_Y, "500,200 531,200 531,240 562,140"),
    ours: orderProcess(BASE_END_Y, "500,200 531,230 531,200 531,240 562,140"),
    theirs: orderProcess(MOVED_END_Y, "500,200 531,200 531,240 562,100"),
};

export const BEND_X_MOVE_PLAYED = orderProcess(MOVED_END_Y, "500,219 531,230 531,240 562,100");

/** The merge with the bend point 6 px off the play. */
export const BEND_OFF_THE_PLAY = orderProcess(MOVED_END_Y, "500,219 531,236 531,240 562,100");
