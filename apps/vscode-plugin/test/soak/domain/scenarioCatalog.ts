export const SCENARIO_NAMES = [
    "race-band",
    "drag-across-peer",
    "label-typing",
    "panel-typing",
    "peer-empties",
    "undo-after-peer",
    "save",
] as const;

export type ScenarioName = (typeof SCENARIO_NAMES)[number];

export function isScenarioName(text: string): text is ScenarioName {
    return (SCENARIO_NAMES as readonly string[]).includes(text);
}

/** The criteria of "usable" on the epic a scenario feeds. */
export type Criterion = 4 | 5 | 7;

export interface ScenarioFacts {
    readonly criteria: readonly Criterion[];
    /** What one try does, for the summary. */
    readonly does: string;
    /** Whether a try makes a local edit that should reach the room. */
    readonly localEdit: boolean;
    /** What the scenario cannot see, printed instead of a 0. */
    readonly limits: readonly string[];
}

export const SCENARIO_FACTS: Record<ScenarioName, ScenarioFacts> = {
    "race-band": {
        criteria: [4, 5, 7],
        does: "drags Task_ShipOrder; the peer renames Task_CheckOrder aimed at our write",
        localEdit: true,
        limits: [
            "race band: only tries with a designIQ refusal test design-iq#521; the others prove nothing about it",
        ],
    },
    "drag-across-peer": {
        criteria: [5],
        does: "holds a drag of Task_ShipOrder while the peer's rename is drawn, then drops it",
        localEdit: true,
        limits: [],
    },
    "label-typing": {
        criteria: [5],
        does: "types a label of Task_ShipOrder while the peer's rename is drawn, then Enter",
        localEdit: true,
        limits: [],
    },
    "panel-typing": {
        criteria: [5],
        does: "types the name of Task_ShipOrder in the panel; the peer renames 100 ms later",
        localEdit: true,
        limits: [],
    },
    "peer-empties": {
        criteria: [5, 7],
        does: "the peer empties the room, we try a drag, the peer restores the text",
        localEdit: false,
        limits: [],
    },
    "undo-after-peer": {
        criteria: [4],
        does: "drags EndEvent_OrderShipped, the peer renames Task_CheckOrder, Ctrl+Z",
        localEdit: true,
        limits: ["Ctrl+Z: which undo stack ran (VS Code's document or bpmn-js) is not seen"],
    },
    "save": {
        criteria: [7],
        does: "the peer renames to a non-ASCII name of a new length, we drag, Ctrl+S",
        localEdit: true,
        limits: ["save: mechanism B of design-iq#522 (files over 192 KiB) is not covered"],
    },
};

/** What no scenario can see, printed with every summary. */
export const RUN_LIMITS: readonly string[] = [
    "wedge: probed by one follow-up drag per try; a wedge of label or panel commands is not seen",
    "a local edit counts as kept when its change is in the room's text; a change merged into another shape is not told apart",
];
