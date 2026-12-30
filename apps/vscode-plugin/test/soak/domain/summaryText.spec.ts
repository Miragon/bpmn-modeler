import { describe, expect, it } from "vitest";

import { ALL_DETECTORS_SEE, tallyRun } from "./runTally";
import { formatRunSummary, formatSideBySide, type StateSummary } from "./summaryText";
import type { SameElementJudgement, TryVerdict } from "./tryClassification";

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
        afterFollowUp: { fileModifiedSince: 0, leftDirty: false },
        uncleanStart: null,
        refusals: { total: 0, ours: 0, designIq: 0 },
        band: "miss",
        offsetMs: 1,
        fireDelayMs: -4,
        undo: null,
        undoAfterOwnEdit: null,
        undoProof: null,
        peerShown: null,
        peerShownMs: null,
        peerShownClockUncertaintyMs: null,
        panelTiming: null,
        dragDelta: null,
        notices: [],
        pageErrors: 0,
        findings: [],
        sameElement: null,
        merges: [],
        fullImports: [],
        lostEdit: null,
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
            fixture: { name: "order", bytes: 4_600, shapes: 4, generated: false },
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

describe("formatRunSummary's shown times, crossings and drops", () => {
    const shownTries = (scenario: TryVerdict["scenario"], times: (number | null)[]) =>
        times.map((ms) =>
            verdict({
                scenario,
                band: null,
                peerShown: ms === null ? "notShown" : "shown",
                peerShownMs: ms,
            }),
        );

    it("prints the median and the p95 of the peer's shown time per scenario", () => {
        const text = formatRunSummary(
            summary("main", [
                ...shownTries("label-typing", [80, 90, 140]),
                ...shownTries("save", [300]),
            ]),
        );
        expect(text).toMatch(
            /label-typing: peer's change shown: median 90 ms, p95 140 ms over 3 tries/,
        );
        expect(text).toMatch(/save: peer's change shown: median 300 ms, p95 300 ms over 1 tries/);
    });

    it("prints how far the page's clock could be off", () => {
        const text = formatRunSummary(
            summary(
                "main",
                [0.4, 1.5, 0.6].map((uncertainty, index) =>
                    verdict({
                        scenario: "label-typing",
                        band: null,
                        peerShown: "shown",
                        peerShownMs: 80 + index,
                        peerShownClockUncertaintyMs: uncertainty,
                    }),
                ),
            ),
        );
        expect(text).toMatch(
            /label-typing: peer's change shown: median 81 ms, p95 82 ms over 3 tries; page clock within ± 0.6 ms \(median\), ± 1.5 ms at most/,
        );
    });

    it("says when the p95 lies above the wait, and how many were not shown", () => {
        const text = formatRunSummary(summary("main", shownTries("label-typing", [80, null])));
        expect(text).toMatch(
            /label-typing: peer's change shown: median above 3 s, p95 above 3 s over 2 tries; 1 not shown within 3 s/,
        );
    });

    it("counts the panel crossings and the drops", () => {
        const text = formatRunSummary(
            summary("main", [
                verdict({ scenario: "panel-typing", band: null, panelTiming: "crossedFieldKept" }),
                verdict({
                    scenario: "panel-typing",
                    band: null,
                    panelTiming: "crossedFieldReplaced",
                }),
                verdict({
                    scenario: "panel-typing",
                    band: null,
                    panelTiming: "crossedFieldReplaced",
                }),
                verdict({
                    scenario: "panel-typing",
                    band: null,
                    panelTiming: "committedBeforePeer",
                }),
                verdict({ scenario: "drag-across-peer", band: null, dragDelta: "asDragged" }),
                verdict({ scenario: "drag-across-peer", band: null, dragDelta: "partial" }),
            ]),
        );
        expect(text).toMatch(
            /panel-typing: crossings: 3 of 4 \(the peer's change painted while our value waited in the debounce: the field showed our value 1, another value 2\); committed before the peer 1, peer before the typing ended 0, not shown 0/,
        );
        expect(text).toMatch(
            /drag-across-peer: drop as dragged 1 of 2 \(partial 1, overshot 0, reversed 0, off axis 0, not moved 0\)/,
        );
    });

    it("names what the follow-up drag left and why tries started unclean", () => {
        const text = formatRunSummary(
            summary("main", [
                verdict({
                    scenario: "panel-typing",
                    band: null,
                    afterFollowUp: { fileModifiedSince: 1, leftDirty: true },
                }),
                verdict({
                    scenario: "panel-typing",
                    band: null,
                    uncleanStart: { reason: "a dirty document", leftDirty: true },
                }),
            ]),
        );
        expect(text).toContain(
            'panel-typing: after the follow-up drag: 1 "File Modified Since", 1 tries left the tab dirty',
        );
        expect(text).toContain(
            "panel-typing: started unclean, the previous try left a dirty document: 1 tries",
        );
        expect(text).toContain("1 tries started on a tab the previous try left dirty");
    });

    it("names the fixture", () => {
        const large = summary("main", [verdict()]);
        const text = formatRunSummary({
            ...large,
            facts: {
                ...large.facts,
                fixture: { name: "large-500", bytes: 312_691, shapes: 500, generated: true },
            },
        });
        expect(text).toMatch(
            /fixture\s+large-500 \(500 shapes, 305 KiB, generated, written as our editor writes it\)/,
        );
    });
});

const PEER_WON: SameElementJudgement = {
    aim: "throttleHeld",
    aimDelayMs: null,
    aimMissed: null,
    crossing: { order: "peerFirst", path: "hostMergeRefused", dropReason: "sameLines" },
    winners: { room: "peers", document: "peers", canvas: "peers" },
    roomName: "Peer 0",
    verdict: "peerWonAndTold",
    notice: {
        namesElement: true,
        by: "nameBefore",
        namesTypedText: false,
        namesOtherElements: false,
    },
};

const peerFirstTry = (dropToNoticeMs: number) =>
    verdict({
        scenario: "same-element-peer-first",
        band: null,
        local: "lostWithNotice",
        peer: "none",
        sameElement: PEER_WON,
        lostEdit: {
            outcome: "timed",
            dropToNoticeMs,
            gestureToNoticeMs: dropToNoticeMs + 50,
            uncertaintyMs: 1.5,
            noticeText: 'Your last edit of "Ship order" in order.bpmn was discarded.',
        },
    });

const oursFirstTry = (overrides: Partial<SameElementJudgement>) =>
    verdict({
        scenario: "same-element-ours-first",
        band: null,
        peer: "none",
        sameElement: {
            ...PEER_WON,
            crossing: { order: "oursFirst", path: "roomCrossing", dropReason: null },
            notice: null,
            ...overrides,
        },
        lostEdit: { outcome: "noDrop" },
    });

describe("formatRunSummary on the same element", () => {
    const text = formatRunSummary(
        summary("main", [
            peerFirstTry(1_010),
            peerFirstTry(1_030),
            verdict({
                scenario: "same-element-peer-first",
                band: null,
                local: "notMade",
                peer: "none",
                sameElement: {
                    ...PEER_WON,
                    aimMissed: "editorNotReopened",
                    crossing: { order: "none", path: "aimMissed", dropReason: null },
                    verdict: "notACrossing",
                },
                lostEdit: { outcome: "noDrop" },
            }),
            oursFirstTry({
                aim: "roomCrossing",
                winners: { room: "mixed", document: "mixed", canvas: "mixed" },
                roomName: "Ours 1Peer 1",
                verdict: "mixed",
            }),
            oursFirstTry({
                aim: "vsCodeBand",
                aimDelayMs: 4,
                crossing: { order: "oursFirst", path: "designIqRefused", dropReason: null },
                winners: { room: "ours", document: "ours", canvas: "ours" },
                roomName: "Ours 2",
                verdict: "oursWon",
            }),
        ]),
    );

    it.each([
        /same-element-peer-first: aim: throttle held 3; crossings: peer first \(host merge refused 2\); drop reasons: sameLines 2; no crossing: aim missed 1 \(editorNotReopened 1\)/,
        /same-element-peer-first: winner room\/document\/canvas: peer 3\/3\/3/,
        /same-element-peer-first: notice named the element in 2 of 2 drops \(by its name before 2\), elements not edited too in 0, our typed text in 0; with a notice that names nothing 0; no notice 0/,
        /same-element-peer-first: drop log line to notice: median 1030 ms, p95 1030 ms over 2 drops \(clock ± 1\.5 ms\); gesture to notice: median 1080 ms, p95 1080 ms/,
        /same-element-ours-first: aim: room crossing 1, VS Code band 1; crossings: ours first \(room crossing 1, designIQ refused 1\); staircase at \+4 ms/,
        /same-element-ours-first: winner room\/document\/canvas: ours 1\/1\/1, mixed 1\/1\/1 \("Ours 1Peer 1"\)/,
        /criterion 1: not measured/,
        /criterion 3: not met/,
        /peer first: 2 crossings: peer won and told 2/,
    ])("prints %s", (pattern) => {
        expect(text).toMatch(pattern);
    });
});

const mergingTry = (ms: number, unitsTried = 0, outcome = "merged") =>
    verdict({
        merges: [{ ms, attempts: 1, unitsTried, gateRuns: 1, characters: 4_600, outcome }],
        fullImports: unitsTried > 0 ? ["the patch threw", "… has no bounds"] : ["the patch threw"],
    });

describe("formatRunSummary's merges and full imports", () => {
    it("prints what the merges cost, how they ended and why texts were imported in full", () => {
        const text = formatRunSummary(
            summary("main", [
                mergingTry(12.3),
                mergingTry(45.2),
                mergingTry(80, 2, "refused: sameLines"),
            ]),
        );

        expect(text).toContain(
            "race-band: merges of crossing edits: 3, median 45.2 ms, at most 80 ms, tried in parts 1; merged 2, refused: sameLines 1",
        );
        expect(text).toContain("race-band: full imports: 4 (the patch threw 3, … has no bounds 1)");
    });

    it("says that none was logged instead of a time of 0", () => {
        const text = formatRunSummary(summary("main", [verdict()]));

        expect(text).toContain("race-band: merges of crossing edits: none logged");
        expect(text).toContain("race-band: full imports: none logged");
    });
});

describe("formatSideBySide", () => {
    it("puts the merges' times and the full imports in rows", () => {
        const text = formatSideBySide([
            summary("main", [mergingTry(12.3), mergingTry(80, 2)]),
            summary("main+531+532", [verdict()]),
        ]);

        expect(text).toMatch(/merge of a crossing edit, median \(ms\)\s+80\s+-/);
        expect(text).toMatch(/merge of a crossing edit, at most \(ms\)\s+80\s+-/);
        expect(text).toMatch(/merges tried in parts\s+1\s+0/);
        expect(text).toMatch(/full imports\s+3\s+0/);
    });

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

    it("puts each scenario's p95 of the shown time in a row", () => {
        const shown = (ms: number) =>
            verdict({ scenario: "label-typing", band: null, peerShown: "shown", peerShownMs: ms });
        const text = formatSideBySide([
            summary("main", [shown(120)]),
            summary("main+531+532", [shown(90)]),
        ]);
        expect(text).toMatch(/label-typing: peer shown p95 \(ms\)\s+120\s+90/);
    });

    it("puts the same element's verdicts, the notice's p95 and every criterion in rows", () => {
        const text = formatSideBySide([
            summary("main", [peerFirstTry(1_010), oursFirstTry({ verdict: "oursWon" })]),
            summary("main+531+532", [peerFirstTry(1_050)]),
        ]);
        expect(text).toMatch(/same element: peer won and told\s+1\s+1/);
        expect(text).toMatch(/same element: ours won\s+1\s+0/);
        expect(text).toMatch(/same element: mixed\s+0\s+0/);
        for (const failing of ["peer won silently", "split", "both lost", "element gone"]) {
            expect(text).toMatch(new RegExp(`same element: ${failing}\\s+0\\s+0`));
        }
        expect(text).toMatch(/notice after the drop p95 \(ms\)\s+1010\s+1050/);
        for (const criterion of [1, 3, 4, 5, 7]) {
            expect(text).toMatch(new RegExp(`criterion ${criterion}\\s+(met|not)`));
        }
    });
});
