export const SCENARIO_NAMES = [
    "race-band",
    "drag-across-peer",
    "label-typing",
    "panel-typing",
    "peer-empties",
    "undo-after-peer",
    "save",
    "save-large-change",
] as const;

export type ScenarioName = (typeof SCENARIO_NAMES)[number];

export function isScenarioName(text: string): text is ScenarioName {
    return (SCENARIO_NAMES as readonly string[]).includes(text);
}

/** The criteria of "usable" on the epic the soak checks. */
export type Criterion = 4 | 5 | 7;

/** What each scenario cannot see, printed instead of a 0. */
const SCENARIO_LIMITS: Record<ScenarioName, readonly string[]> = {
    "race-band": [
        "race band: only tries with a designIQ refusal test design-iq#521; the others prove nothing about it",
    ],
    "drag-across-peer": [],
    "label-typing": [],
    "panel-typing": [],
    "peer-empties": [],
    "undo-after-peer": ["Ctrl+Z: which undo stack ran (VS Code's document or bpmn-js) is not seen"],
    "save": [],
    "save-large-change": [],
};

/** designIQ's mechanism B of design-iq#522 fails saves of files above this. */
const MECHANISM_B_BYTES = 192 * 1024;

export function isSaveScenario(name: ScenarioName): boolean {
    return name === "save" || name === "save-large-change";
}

/** Without `--scenarios`: every scenario that can reach what it is for on a fixture of `fixtureBytes`. */
export function defaultScenarios(fixtureBytes: number): readonly ScenarioName[] {
    return fixtureBytes > MECHANISM_B_BYTES
        ? SCENARIO_NAMES
        : SCENARIO_NAMES.filter((name) => name !== "save-large-change");
}

/** What the scenarios run cannot see on a fixture of `fixtureBytes`. */
export function limitsOf(scenarios: readonly ScenarioName[], fixtureBytes: number): string[] {
    const large = fixtureBytes > MECHANISM_B_BYTES;
    const coversMechanismB = large && scenarios.includes("save-large-change");
    return [
        ...scenarios.flatMap((scenario) => SCENARIO_LIMITS[scenario]),
        ...(scenarios.some(isSaveScenario) && !coversMechanismB
            ? ["save: mechanism B of design-iq#522 (files over 192 KiB) is not covered"]
            : []),
        ...(scenarios.includes("save-large-change") && !large
            ? ["save-large-change: the fixture is below 192 KiB, so it reaches no mechanism B"]
            : []),
    ];
}

/** What no scenario can see, printed with every summary. */
export const RUN_LIMITS: readonly string[] = [
    "wedge: probed by one follow-up drag per try; a wedge of label or panel commands is not seen",
    "a local edit counts as kept when its change is in the room's text; a change merged into another shape is not told apart",
];
