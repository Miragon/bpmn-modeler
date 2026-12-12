import { describe, expect, it } from "vitest";

import { ALL_DETECTORS_SEE, tallyRun } from "./runTally";
import { formatRunSummary, formatSideBySide, type StateSummary } from "./summaryText";
import type { TryVerdict } from "./tryClassification";

function verdict(overrides: Partial<TryVerdict> = {}): TryVerdict {
    return {
        scenario: "race-band",
        tryIndex: 0,
        startedAt: 0,
        durationMs: 2_000,
        harnessError: null,
        local: "kept",
        peer: "kept",
        diverged: false,
        wedged: false,
        followUpLost: false,
        followUpFailed: false,
        blankCanvas: false,
        stuckOverlays: [],
        saveErrors: 0,
        fileModifiedSince: 0,
        tabLeftDirty: false,
        refusals: { total: 0, ours: 0, designIq: 0 },
        band: "miss",
        offsetMs: 1,
        fireDelayMs: -4,
        undo: null,
        undoAfterOwnEdit: null,
        undoProof: null,
        notices: [],
        pageErrors: 0,
        findings: [],
        ...overrides,
    };
}

function summary(stateSpec: string, verdicts: TryVerdict[]): StateSummary {
    return {
        facts: {
            designIq: {
                stateSpec,
                baseRef: "main",
                baseCommit: "bb7182e0123456789",
                baseDescribe: "v5.21.0-4-gbb7182e",
                merged: stateSpec.includes("531")
                    ? [
                          { label: "#531", commit: "1111111aaaa" },
                          { label: "#532", commit: "2222222bbbb" },
                      ]
                    : [],
                commit: stateSpec.includes("531") ? "4d4f836cccc" : "bb7182e0123456789",
                dirty: false,
                extensionVersion: "5.21.0",
                nodeVersion: "v24.21.0",
            },
            ours: { commit: "d5409d9cc0000", dirty: true, version: "1.29.0" },
            vscode: { version: "1.149.0", platform: "linux-arm64" },
            startedAt: "2026-12-11T12:00:00.000Z",
            durationMs: 125_000,
            detectors: ALL_DETECTORS_SEE,
            untilBandHits: null,
        },
        tally: tallyRun(verdicts),
    };
}

describe("formatRunSummary", () => {
    const text = formatRunSummary(
        summary("main+531+532", [
            verdict(),
            verdict({ local: "lostLogOnly" }),
            verdict({
                local: "lostWithNotice",
                notices: [
                    {
                        kind: "ourDroppedEdit",
                        text: "Your last edit in order.bpmn could not be written to the file.",
                    },
                ],
            }),
        ]),
    );

    it.each([
        /designIQ\s+main\+531\+532 = 4d4f836 \(base main bb7182e, v5\.21\.0-4-gbb7182e; merged #531 1111111, #532 2222222\)/,
        /designIQ VS Code extension 5\.21\.0, Live Host from the same commit, Node v24\.21\.0/,
        /ours\s+vs-code-bpmn-modeler 1\.29\.0 at d5409d9 \(uncommitted changes\)/,
        /VS Code 1\.149\.0 linux-arm64/,
        /3 tries in 2 min 5 s/,
    ])("names the facts of the run: %s", (pattern) => {
        expect(text).toMatch(pattern);
    });

    it("prints one row per scenario with the lost edits split by whether a notice said so", () => {
        expect(text).toMatch(/race-band\s+3\s+2 \(1 silent, 1 with a notice\)/);
    });

    it("counts a loss only our log names as silent, and says it was logged", () => {
        expect(text).toMatch(/race-band: lost silently: 1 in our log only, 0 not logged either/);
    });

    it("prints no lost edits for a scenario that made no local edit", () => {
        const empties = formatRunSummary(
            summary("main", [verdict({ scenario: "peer-empties", local: "none", band: null })]),
        );
        expect(empties).toMatch(/peer-empties\s+1\s+-\s/);
    });

    it("says when the race band stopped before the band hits asked for", () => {
        const capped = summary("main", [verdict()]);
        const cappedText = formatRunSummary({
            ...capped,
            facts: { ...capped.facts, untilBandHits: 5 },
        });
        expect(cappedText).toMatch(/race-band: asked for 5 designIQ band hits, got 0 in 1 tries/);
    });

    it("names the tries whose follow-up drag could not be made", () => {
        const failed = formatRunSummary(summary("main", [verdict({ followUpFailed: true })]));
        expect(failed).toMatch(/race-band: follow-up drag could not be made in 1 tries/);
    });

    it("prints what each Ctrl+Z of the undo scenario undid", () => {
        const undo = formatRunSummary(
            summary("main", [
                verdict({
                    scenario: "undo-after-peer",
                    band: null,
                    undo: "cleared",
                    undoAfterOwnEdit: "localUndone",
                    undoProof: "arrived",
                }),
                verdict({
                    scenario: "undo-after-peer",
                    band: null,
                    undo: "lost",
                    undoAfterOwnEdit: "localNotInRoom",
                    undoProof: "silent",
                }),
            ]),
        );
        expect(undo).toMatch(
            /undo-after-peer: Ctrl\+Z after the peer's change: told the undo history was reset 1, nothing undone and no hint 1, undid our edit only 0, the peer's change only 0, both 0; our edit not in the room before the key 0/,
        );
        expect(undo).toMatch(
            /undo-after-peer: both Ctrl\+Z keys shown to reach the editor in 1 tries, no sign of one in 1, not judged in 0/,
        );
        expect(undo).toMatch(
            /undo-after-peer: Ctrl\+Z after our own edit on top undid: our edit only 1, the peer's change only 0, both 0, nothing 0; our edit not in the room before the key 1/,
        );
    });

    it("lists the notices shown", () => {
        expect(text).toMatch(/1× Your last edit in order\.bpmn could not be written to the file\./);
    });

    it("prints the race band's hits and refusals", () => {
        expect(text).toMatch(
            /band hits: 0 designIQ refusals in 3 aimed tries \(refusals 0, ours 0\)/,
        );
    });

    it("says what it did not measure instead of printing 0", () => {
        expect(text).toMatch(/criterion 4: not measured/);
        expect(text).toMatch(/Not measured:/);
        expect(text).toMatch(/wedge: probed by one follow-up drag/);
        expect(text).toMatch(/save not run/);
    });

    it("names a blind detector", () => {
        const blind = formatRunSummary({
            ...summary("main", [verdict()]),
            facts: {
                ...summary("main", []).facts,
                detectors: { refusalLog: true, noticeDom: false, saveErrorLog: true },
            },
        });
        expect(blind).toMatch(/notice detector blind/);
    });

    it("marks a checkout with uncommitted changes", () => {
        const dirty = summary(".", [verdict()]);
        const text = formatRunSummary({
            ...dirty,
            facts: {
                ...dirty.facts,
                designIq: {
                    ...dirty.facts.designIq,
                    baseRef: null,
                    baseDescribe: null,
                    dirty: true,
                },
            },
        });
        expect(text).toMatch(
            /designIQ\s+\. = bb7182e \(the checkout as it is, with uncommitted changes\)/,
        );
    });
});

describe("formatSideBySide", () => {
    it("puts the states in columns", () => {
        const text = formatSideBySide([
            summary("main", [
                verdict({
                    peer: "reverted",
                    band: "hit",
                    refusals: { total: 1, ours: 0, designIq: 1 },
                }),
            ]),
            summary("main+531+532", [verdict()]),
        ]);
        const header = text.split("\n").find((line) => line.includes("main+531+532"));
        expect(header).toMatch(/main\s+main\+531\+532/);
        expect(text).toMatch(/peer changes reverted\s+1\s+0/);
        expect(text).toMatch(/edits lost silently\s+0\s+0/);
        expect(text).toMatch(/edits lost with a notice\s+0\s+0/);
        expect(text).toMatch(/criterion 4\s+not met\s+not measured/);
        expect(text).toMatch(/Ctrl\+Z shown to reach the editor\s+0\s+0/);
    });
});
