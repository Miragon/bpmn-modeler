import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
    classifyPanelTiming,
    documentOrderAgrees,
    isPanelCrossing,
    panelCrossingFindings,
    nextPanelWriteDelay,
    PANEL_DEBOUNCE_MS,
    PANEL_WINDOW_TARGETS_MS,
} from "./panelCrossing";
import { aimAfter, INITIAL_AIM } from "./raceAim";

const TYPED = "Ship parcel 3";
const drawn = (
    panelValue: string | null,
    oursLabel: string | null,
    lastPanelInputValue: string | null = panelValue,
) => ({
    domAt: 10,
    paintedAt: 12,
    panelValue,
    oursLabel,
    lastPanelInputAt: 5,
    lastPanelInputValue,
});

describe("classifyPanelTiming", () => {
    it.each([
        [
            "painted while the field showed the value waiting in the debounce",
            drawn(TYPED, "Ship order"),
            "crossedFieldKept",
        ],
        [
            "painted after our value reached the canvas",
            drawn(TYPED, "Ship parcel\n3"),
            "committedBeforePeer",
        ],
        ["painted before the typing ended", drawn("Ship par", "Ship order"), "peerBeforeTyped"],
        [
            "painted while the field showed the old name, the whole value typed",
            drawn("Ship order", "Ship order", TYPED),
            "crossedFieldReplaced",
        ],
        ["never drawn", null, "notShown"],
        [
            "drawn, but not yet painted",
            { ...drawn(TYPED, "Ship order"), paintedAt: null },
            "notShown",
        ],
    ] as const)("%s: %s", (_name, sighting, expected) => {
        expect(classifyPanelTiming({ typed: TYPED, sighting })).toBe(expected);
    });
});

describe("documentOrderAgrees", () => {
    const isOurs = (text: string) => text.includes("ours");
    const isPeers = (text: string) => text.includes("peer");
    it.each([
        [
            "the peer's change came first",
            [
                { at: 1, text: "peer" },
                { at: 2, text: "peer ours" },
            ],
            true,
        ],
        [
            "ours came first",
            [
                { at: 1, text: "ours" },
                { at: 2, text: "peer ours" },
            ],
            false,
        ],
        ["one of them never reached the document", [{ at: 1, text: "peer" }], true],
    ])("on a crossing: %s", (_name, changes, agrees) => {
        expect(documentOrderAgrees(changes, isOurs, isPeers)).toBe(agrees);
    });
});

describe("isPanelCrossing", () => {
    it.each([
        ["crossedFieldKept", true],
        ["crossedFieldReplaced", true],
        ["committedBeforePeer", false],
        ["peerBeforeTyped", false],
        ["notShown", false],
    ] as const)("%s: %s", (timing, expected) => {
        expect(isPanelCrossing(timing)).toBe(expected);
    });
});

describe("panelCrossingFindings", () => {
    const isOurs = (text: string) => text.includes("ours");
    const isPeers = (text: string) => text.includes("peer");
    const oursFirst = [
        { at: 1, text: "ours" },
        { at: 2, text: "peer ours" },
    ];
    const disagree = ["panel crossing: page and document order disagree"];

    it.each([
        ["crossedFieldKept", oursFirst, disagree],
        ["crossedFieldReplaced", oursFirst, disagree],
        ["committedBeforePeer", oursFirst, []],
        [
            "crossedFieldKept",
            [
                { at: 1, text: "peer" },
                { at: 2, text: "peer ours" },
            ],
            [],
        ],
    ] as const)("%s, with the document's order given: %j", (timing, changes, expected) => {
        expect(panelCrossingFindings({ timing, changes, isOurs, isPeers })).toEqual(expected);
    });
});

describe("nextPanelWriteDelay", () => {
    it("aims every target inside the panel's debounce", () => {
        expect(Math.max(...PANEL_WINDOW_TARGETS_MS)).toBeLessThan(PANEL_DEBOUNCE_MS);
        expect(
            PANEL_WINDOW_TARGETS_MS.map((_, index) => nextPanelWriteDelay(INITIAL_AIM, index)),
        ).toEqual(PANEL_WINDOW_TARGETS_MS);
    });

    it("writes earlier by the time the peer's change takes to be drawn", () => {
        let aim = INITIAL_AIM;
        for (let index = 0; index < 5; index++) aim = aimAfter(aim, 100, 220);
        expect(nextPanelWriteDelay(aim, 2)).toBe(PANEL_WINDOW_TARGETS_MS[2] - 120);
    });

    it("writes at once when the drawing takes longer than the target", () => {
        const aim = aimAfter(INITIAL_AIM, 0, 400);
        expect(nextPanelWriteDelay(aim, 0)).toBe(0);
    });

    it("matches the panel's debounce in the product", () => {
        const source = readFileSync(
            new URL(
                "../../../../../libs/properties-panel/src/debounceInput/flushableDebounceInput.ts",
                import.meta.url,
            ),
            "utf8",
        );
        expect(Number(/PANEL_INPUT_DEBOUNCE_MS = (\d+)/.exec(source)?.[1])).toBe(PANEL_DEBOUNCE_MS);
    });
});
