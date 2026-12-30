export const SCENARIO_NAMES = [
    "race-band",
    "drag-across-peer",
    "label-typing",
    "panel-typing",
    "panel-list-item-typing",
    "peer-empties",
    "undo-after-peer",
    "save",
    "same-element-peer-first",
    "same-element-ours-first",
    "wide-edit",
] as const;

export type ScenarioName = (typeof SCENARIO_NAMES)[number];

export function isScenarioName(text: string): text is ScenarioName {
    return (SCENARIO_NAMES as readonly string[]).includes(text);
}

/** The criteria of "usable" on the epic the soak checks. */
export type Criterion = 1 | 3 | 4 | 5 | 7;

/** What each scenario cannot see, printed instead of a 0. */
const SCENARIO_LIMITS: Record<ScenarioName, readonly string[]> = {
    "race-band": [
        "race band: only tries with a designIQ refusal test design-iq#521; the others prove nothing about it",
    ],
    "drag-across-peer": [],
    "label-typing": [],
    "panel-typing": [],
    "panel-list-item-typing": [
        "list item: a C7 input parameter's name field only; a C8 input mapping, a header, an extension property and a FEEL field are not played",
        "list item: the peer writes 100 ms after our last key, not aimed at the paint; the field is read once the chain settled, not at the paint",
        "list item: the focus is read in our page; whether VS Code's window kept it is told only by the keys that reached the room",
    ],
    "peer-empties": [],
    "undo-after-peer": ["Ctrl+Z: which undo stack ran (VS Code's document or bpmn-js) is not seen"],
    "save": [],
    "same-element-peer-first": [
        "same element = the same line (a task's name); a change of other lines of one element merges and is not played",
        "peer first is aimed through the page's import throttle with a primer change of another element; a crossing without a waiting import is sampled only by the band staircase of same-element-ours-first",
        "notice timing comes from forced same-line drops; mixed-cause notices and drops covered by an open notice are not timed",
        "a notice that names another element by its id alone is not seen as naming elements not edited",
    ],
    "same-element-ours-first": [
        "ours first in the room is played by holding the peer's connection (a peer with latency); in VS Code by a staircase on the peer's fire delay",
        "the loser of a same-element conflict is judged by criterion 3, not counted as a criterion 4 revert",
    ],
    "wide-edit": [
        "wide edit: one gesture deletes two elements, one of which the peer renamed; edits of more parts, and parts only the gate refuses, are not played",
        "wide edit: judged by the deletion that does not clash; the other is dropped on purpose and not counted as lost",
        "wide edit: on the order model the follow-up drag's element is deleted, so no wedge is probed there",
    ],
};

/** designIQ's mechanism B of design-iq#522 fails saves of files above this. */
export const MECHANISM_B_BYTES = 192 * 1024;

export function isSaveScenario(name: ScenarioName): boolean {
    return name === "save";
}

/** Our edit and the peer's change of one element, judged by criteria 1 and 3. */
export function isSameElementScenario(name: ScenarioName): boolean {
    return name === "same-element-peer-first" || name === "same-element-ours-first";
}

/** A scenario that loses our edit on purpose, so criterion 1 can time and read its notice. */
export function forcesLoss(name: ScenarioName): boolean {
    return name === "same-element-peer-first";
}

/** What the scenarios run cannot see on a fixture of `fixtureBytes`. */
export function limitsOf(scenarios: readonly ScenarioName[], fixtureBytes: number): string[] {
    const large = fixtureBytes > MECHANISM_B_BYTES;
    return [
        ...scenarios.flatMap((scenario) => SCENARIO_LIMITS[scenario]),
        ...(scenarios.some(isSaveScenario) && !large
            ? ["save: mechanism B of design-iq#522 (files over 192 KiB) is not covered"]
            : []),
        // There a save after a plain drag fails too, so a failed save has no control to tell it by.
        ...(large
            ? [
                  "save: on a fixture over 192 KiB the soak does not tell which of design-iq#522's mechanisms failed a save",
              ]
            : []),
    ];
}

/** What no scenario can see, printed with every summary. */
export const RUN_LIMITS: readonly string[] = [
    "wedge: probed by one follow-up drag per try; a wedge of label or panel commands is not seen",
    "a local edit counts as kept when its change is in the room's text; a change merged into another shape is not told apart",
];
