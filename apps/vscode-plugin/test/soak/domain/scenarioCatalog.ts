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

/** The criteria of "usable" on the epic the soak checks. */
export type Criterion = 4 | 5 | 7;

/** What each scenario cannot see, printed instead of a 0. */
export const SCENARIO_LIMITS: Record<ScenarioName, readonly string[]> = {
    "race-band": [
        "race band: only tries with a designIQ refusal test design-iq#521; the others prove nothing about it",
    ],
    "drag-across-peer": [],
    "label-typing": [],
    "panel-typing": [],
    "peer-empties": [],
    "undo-after-peer": ["Ctrl+Z: which undo stack ran (VS Code's document or bpmn-js) is not seen"],
    "save": ["save: mechanism B of design-iq#522 (files over 192 KiB) is not covered"],
};

/** What no scenario can see, printed with every summary. */
export const RUN_LIMITS: readonly string[] = [
    "wedge: probed by one follow-up drag per try; a wedge of label or panel commands is not seen",
    "a local edit counts as kept when its change is in the room's text; a change merged into another shape is not told apart",
];
