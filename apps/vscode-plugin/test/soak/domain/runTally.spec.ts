import { describe, expect, it } from "vitest";

import type { CriterionVerdict } from "./criterionVerdict";
import { ALL_DETECTORS_SEE, criterionVerdicts, MIN_BAND_HITS, tallyRun } from "./runTally";
import {
    MIN_FORCED_LOSSES,
    MIN_SAME_ELEMENT_CROSSINGS,
    NOTICE_P95_PROPOSAL_MS,
} from "./sameElementCriteria";
import type { Criterion } from "./scenarioCatalog";
import type { SameElementJudgement, TryVerdict } from "./tryClassification";

function criterionNamed(verdicts: readonly CriterionVerdict[], criterion: Criterion) {
    const found = verdicts.find((verdict) => verdict.criterion === criterion);
    if (!found) throw new Error(`no verdict on criterion ${criterion}`);
    return found;
}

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
        band: null,
        offsetMs: null,
        fireDelayMs: null,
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

const raceTry = (overrides: Partial<TryVerdict> = {}) =>
    verdict({ scenario: "race-band", band: "miss", ...overrides });

/** An undo-after-peer try whose two Ctrl+Z were both shown to reach the editor. */
const undoTry = (overrides: Partial<TryVerdict> = {}) =>
    verdict({
        scenario: "undo-after-peer",
        undo: "cleared",
        undoAfterOwnEdit: "localUndone",
        undoProof: "arrived",
        ...overrides,
    });

describe("tallyRun", () => {
    it("sums each scenario's outcomes", () => {
        const tally = tallyRun([
            raceTry(),
            raceTry({
                band: "hit",
                peer: "reverted",
                refusals: { total: 1, ours: 0, designIq: 1 },
            }),
            raceTry({ local: "lostLogOnly", refusals: { total: 1, ours: 1, designIq: 0 } }),
            raceTry({ local: "lostSilently" }),
            raceTry({ local: "lostWithNotice" }),
            raceTry({ local: "notMade", followUpFailed: true }),
            raceTry({ harnessError: "boom", local: "none", peer: "none" }),
            verdict({ scenario: "save", fileModifiedSince: 2, saveErrors: 2, tabLeftDirty: true }),
        ]);
        const race = tally.scenarios.find(({ scenario }) => scenario === "race-band");
        expect(race).toMatchObject({
            tries: 6,
            harnessErrors: 1,
            notMade: 1,
            localEdits: 5,
            kept: 2,
            lostWithNotice: 1,
            lostLogOnly: 1,
            lostSilently: 1,
            followUpFailed: 1,
            peerChanges: 6,
            peerReverted: 1,
            bandHits: 1,
            bandHitReverts: 1,
            refusals: { total: 2, ours: 1, designIq: 1 },
        });
        expect(tally.scenarios.find(({ scenario }) => scenario === "save")).toMatchObject({
            fileModifiedSince: 2,
            saveErrors: 2,
            tabsLeftDirty: 1,
        });
    });

    it("counts what the follow-up drag left and why tries started unclean", () => {
        const [tally] = tallyRun([
            raceTry({ afterFollowUp: { fileModifiedSince: 2, leftDirty: true } }),
            raceTry({ afterFollowUp: null }),
            raceTry({ uncleanStart: { reason: "a dirty document", leftDirty: true } }),
            raceTry({ uncleanStart: { reason: "a dirty document", leftDirty: true } }),
        ]).scenarios;
        expect(tally).toMatchObject({
            followUpFileModifiedSince: 2,
            followUpTabsLeftDirty: 1,
            dirtyStarts: 2,
            uncleanStarts: { "a dirty document": 2 },
        });
    });

    it("keeps the scenarios in the order they ran", () => {
        const tally = tallyRun([verdict({ scenario: "save" }), raceTry()]);
        expect(tally.scenarios.map(({ scenario }) => scenario)).toEqual(["save", "race-band"]);
    });

    it("counts the notices by kind and by text", () => {
        const notice = {
            kind: "ourDroppedEdit" as const,
            text: "Your last edit in order.bpmn could not be written to the file.",
        };
        const tally = tallyRun([raceTry({ notices: [notice] }), raceTry({ notices: [notice] })]);
        expect(tally.scenarios[0].noticesByKind).toEqual({ ourDroppedEdit: 2 });
        expect(tally.scenarios[0].noticeTexts).toEqual([{ text: notice.text, count: 2 }]);
    });

    it("counts what Ctrl+Z undid", () => {
        const tally = tallyRun([
            verdict({ scenario: "undo-after-peer", undo: "peerReverted", peer: "reverted" }),
            verdict({ scenario: "undo-after-peer", undo: "both", peer: "reverted" }),
            verdict({ scenario: "undo-after-peer", undo: "localUndone" }),
            verdict({ scenario: "undo-after-peer", undo: "cleared" }),
            verdict({ scenario: "undo-after-peer", undo: "cleared" }),
            verdict({ scenario: "undo-after-peer", undo: "lost" }),
            verdict({ scenario: "undo-after-peer", undo: "localNotInRoom" }),
        ]);
        expect(tally.scenarios[0].undo).toEqual({
            localUndone: 1,
            peerReverted: 1,
            both: 1,
            cleared: 2,
            lost: 1,
            localNotInRoom: 1,
        });
    });

    it("counts what Ctrl+Z after our own edit undid", () => {
        const tally = tallyRun([
            verdict({ scenario: "undo-after-peer", undoAfterOwnEdit: "localUndone" }),
            verdict({ scenario: "undo-after-peer", undoAfterOwnEdit: "localUndone" }),
            verdict({ scenario: "undo-after-peer", undoAfterOwnEdit: "nothing" }),
            verdict({ scenario: "undo-after-peer", undoAfterOwnEdit: "localNotInRoom" }),
        ]);
        expect(tally.scenarios[0].undoAfterOwnEdit).toEqual({
            localUndone: 2,
            peerReverted: 0,
            both: 0,
            nothing: 1,
            localNotInRoom: 1,
        });
    });
});

describe("tallyRun's Ctrl+Z proof", () => {
    it("counts per try whether its Ctrl+Z keys were shown to reach the editor", () => {
        const tally = tallyRun([
            undoTry(),
            undoTry(),
            undoTry({ undoProof: "silent" }),
            undoTry({ undoProof: "notJudged" }),
        ]);
        expect(tally.scenarios[0].undoProof).toEqual({ arrived: 2, silent: 1, notJudged: 1 });
    });
});

describe("tallyRun's shown times, crossings and drops", () => {
    it("keeps each shown time, a not-shown try as none, and counts an untimed one apart", () => {
        const [tally] = tallyRun([
            verdict({ scenario: "label-typing", peerShown: "shown", peerShownMs: 80 }),
            verdict({ scenario: "label-typing", peerShown: "notShown" }),
            verdict({ scenario: "label-typing", peerShown: "clockUnusable" }),
            verdict({ scenario: "label-typing" }),
        ]).scenarios;
        expect(tally.peerShownSamples).toEqual([80, null]);
        expect(tally.peerShownUntimed).toBe(1);
    });

    it("counts the panel crossings and the drops by outcome", () => {
        const [panel, drag] = tallyRun([
            verdict({ scenario: "panel-typing", panelTiming: "crossedFieldKept" }),
            verdict({ scenario: "panel-typing", panelTiming: "crossedFieldKept" }),
            verdict({ scenario: "panel-typing", panelTiming: "committedBeforePeer" }),
            verdict({ scenario: "drag-across-peer", dragDelta: "asDragged" }),
            verdict({ scenario: "drag-across-peer", dragDelta: "partial" }),
        ]).scenarios;
        expect(panel.panelTimings).toMatchObject({ crossedFieldKept: 2, committedBeforePeer: 1 });
        expect(drag.dragDeltas).toMatchObject({ asDragged: 1, partial: 1 });
    });
});

describe("criterionVerdicts", () => {
    const bandHits = (count: number) =>
        Array.from({ length: count }, () =>
            raceTry({ band: "hit", refusals: { total: 1, ours: 0, designIq: 1 } }),
        );
    const fullRun = (overrides: Partial<TryVerdict>[] = []) =>
        tallyRun([
            ...bandHits(MIN_BAND_HITS),
            raceTry(),
            undoTry(),
            verdict({ scenario: "save" }),
            ...overrides.map((override) => verdict(override)),
        ]);

    it("meets 4, 5 and 7 on a clean run that reached the band", () => {
        const verdicts = criterionVerdicts(fullRun(), ALL_DETECTORS_SEE);
        expect(verdicts.map(({ criterion, status }) => [criterion, status])).toEqual([
            [1, "notMeasured"],
            [3, "notMeasured"],
            [4, "met"],
            [5, "met"],
            [7, "met"],
        ]);
    });

    it("cannot meet 4 when the aim never reached the band", () => {
        const tally = tallyRun([raceTry(), raceTry(), undoTry()]);
        const four = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 4);
        expect(four.status).toBe("notMeasured");
        expect(four.lines.join("\n")).toMatch(/not reached: 0 designIQ refusals in 2 aimed tries/);
    });

    it("cannot meet 4 while the refusal detector is blind", () => {
        const four = criterionNamed(
            criterionVerdicts(fullRun(), { ...ALL_DETECTORS_SEE, refusalLog: false }),
            4,
        );
        expect(four.status).toBe("notMeasured");
        expect(four.lines.join("\n")).toMatch(/detector blind/);
    });

    it("fails 4 on a revert anywhere, measured or not", () => {
        const tally = tallyRun([verdict({ scenario: "label-typing", peer: "reverted" })]);
        const four = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 4);
        expect(four.status).toBe("notMet");
    });

    it("fails 4 when Ctrl+Z reverted a peer's change", () => {
        const tally = fullRun([
            { scenario: "undo-after-peer", undo: "peerReverted", peer: "reverted" },
        ]);
        const four = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 4);
        expect(four.status).toBe("notMet");
        expect(four.lines.join("\n")).toMatch(/Ctrl\+Z: 1 of 2 tries reverted the peer's change/);
    });

    it("says in how many tries Ctrl+Z undid our own edit and kept the peer's change", () => {
        const tally = fullRun([
            { scenario: "undo-after-peer", undo: "cleared", undoAfterOwnEdit: "nothing" },
        ]);
        const four = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 4);
        expect(four.lines.join("\n")).toMatch(
            /Ctrl\+Z after our own edit: 1 of 2 tries undid it and kept the peer's change/,
        );
    });

    it("says in how many tries both Ctrl+Z keys were shown to reach the editor", () => {
        const four = criterionNamed(criterionVerdicts(fullRun(), ALL_DETECTORS_SEE), 4);
        expect(four.lines.join("\n")).toMatch(
            /Ctrl\+Z: both keys shown to reach the editor in 1 of 1 tries/,
        );
    });

    it("cannot meet 4 when one try's Ctrl+Z showed no sign of reaching the editor, though others did", () => {
        const tally = tallyRun([
            ...bandHits(MIN_BAND_HITS),
            undoTry(),
            ...Array.from({ length: 9 }, () =>
                undoTry({ undo: "lost", undoAfterOwnEdit: "nothing", undoProof: "silent" }),
            ),
            verdict({ scenario: "save" }),
        ]);
        const four = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 4);
        expect(four.status).toBe("notMeasured");
        expect(four.lines.join("\n")).toMatch(
            /not measured: Ctrl\+Z showed no sign of reaching the editor in 9 of 10 tries \(no reset hint after the peer's change, or nothing undone after our own edit\), so they do not show that Ctrl\+Z keeps the peer's change/,
        );
    });

    it("cannot meet 4 while a try's own edit was not in the room before a Ctrl+Z", () => {
        const tally = fullRun([
            { scenario: "undo-after-peer", undo: "localNotInRoom", undoProof: "notJudged" },
        ]);
        const four = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 4);
        expect(four.status).toBe("notMeasured");
        expect(four.lines.join("\n")).toMatch(
            /not measured: our edit was not in the room before a Ctrl\+Z in 1 of 2 tries, so their keys cannot be shown to arrive/,
        );
    });

    it("states the upper bound of a zero", () => {
        const four = criterionNamed(criterionVerdicts(fullRun(), ALL_DETECTORS_SEE), 4);
        expect(four.lines.join("\n")).toMatch(
            /0 of 100 designIQ band hits reverted \(95 % upper bound 3 %\)/,
        );
    });

    it("cannot meet 4 on fewer band hits than the epic asks for", () => {
        const tally = tallyRun([...bandHits(7), undoTry()]);
        const four = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 4);
        expect(four.status).toBe("notMeasured");
        expect(four.lines.join("\n")).toMatch(
            /0 of 7 designIQ band hits reverted \(95 % upper bound 42.9 %\)/,
        );
        expect(four.lines.join("\n")).toMatch(
            /not measured: race band: only 7 designIQ band hits, 100 needed/,
        );
    });

    it("judges no criterion as met while a try failed in the harness", () => {
        const verdicts = criterionVerdicts(
            fullRun([{ scenario: "save", harnessError: "boom", local: "none", peer: "none" }]),
            ALL_DETECTORS_SEE,
        );
        expect(verdicts.map(({ status }) => status)).toEqual([
            "notMeasured",
            "notMeasured",
            "notMeasured",
            "notMeasured",
            "notMeasured",
        ]);
        expect(criterionNamed(verdicts, 5).lines.join("\n")).toMatch(
            /not measured: 1 tries failed in the harness/,
        );
    });

    it("still fails a criterion that a clean try failed, harness errors or not", () => {
        const five = criterionNamed(
            criterionVerdicts(
                fullRun([{ wedged: true }, { harnessError: "boom", local: "none", peer: "none" }]),
                ALL_DETECTORS_SEE,
            ),
            5,
        );
        expect(five.status).toBe("notMet");
    });

    it("cannot meet 5 where the follow-up drag could not be made", () => {
        const five = criterionNamed(
            criterionVerdicts(fullRun([{ followUpFailed: true }]), ALL_DETECTORS_SEE),
            5,
        );
        expect(five.status).toBe("notMeasured");
        expect(five.lines.join("\n")).toMatch(/not measured: wedge not probed in 1 tries/);
    });

    it.each([[{ wedged: true }], [{ blankCanvas: true }], [{ stuckOverlays: ["dragGroup"] }]])(
        "fails 5 on %j",
        (override) => {
            const five = criterionNamed(
                criterionVerdicts(fullRun([override]), ALL_DETECTORS_SEE),
                5,
            );
            expect(five.status).toBe("notMet");
        },
    );

    it.each<Partial<TryVerdict>>([
        { fileModifiedSince: 1 },
        { tabLeftDirty: true },
        { afterFollowUp: { fileModifiedSince: 1, leftDirty: false } },
        { afterFollowUp: { fileModifiedSince: 0, leftDirty: true } },
        { uncleanStart: { reason: "a dirty document", leftDirty: true } },
    ])("fails 7 on %j", (override) => {
        const seven = criterionNamed(criterionVerdicts(fullRun([override]), ALL_DETECTORS_SEE), 7);
        expect(seven.status).toBe("notMet");
    });

    it("fails 7 on a save that failed after the follow-up drag, though no save scenario ran", () => {
        const tally = tallyRun([
            raceTry({ afterFollowUp: { fileModifiedSince: 2, leftDirty: true } }),
            raceTry({ uncleanStart: { reason: "a dirty document", leftDirty: true } }),
            raceTry({ uncleanStart: { reason: "a blank canvas", leftDirty: false } }),
        ]);
        const seven = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 7);
        expect(seven.status).toBe("notMet");
        expect(seven.lines).toEqual(
            expect.arrayContaining([
                'after the follow-up drag: 2 "File Modified Since", 1 tries left the tab dirty',
                "1 tries started on a tab the previous try left dirty",
            ]),
        );
    });

    it("does not measure 7 without the save scenario or with a blind save-error detector", () => {
        const withoutSave = tallyRun([raceTry()]);
        expect(criterionNamed(criterionVerdicts(withoutSave, ALL_DETECTORS_SEE), 7).status).toBe(
            "notMeasured",
        );
        expect(
            criterionNamed(
                criterionVerdicts(fullRun(), { ...ALL_DETECTORS_SEE, saveErrorLog: false }),
                7,
            ).status,
        ).toBe("notMeasured");
    });

    it("measures nothing on a run whose tries all failed in the harness", () => {
        const tally = tallyRun([raceTry({ harnessError: "boom", local: "none", peer: "none" })]);
        expect(criterionVerdicts(tally, ALL_DETECTORS_SEE).map(({ status }) => status)).toEqual([
            "notMeasured",
            "notMeasured",
            "notMeasured",
            "notMeasured",
            "notMeasured",
        ]);
    });
});

const NAMED_NOTICE = {
    namesElement: true,
    by: "nameBefore",
    namesTypedText: false,
    namesOtherElements: false,
} as const;

const PEER_WON_AND_TOLD: SameElementJudgement = {
    aim: "throttleHeld",
    aimDelayMs: null,
    aimMissed: null,
    crossing: { order: "peerFirst", path: "hostMergeRefused", dropReason: "sameLines" },
    winners: { room: "peers", document: "peers", canvas: "peers" },
    roomName: "Peer 0",
    verdict: "peerWonAndTold",
    notice: NAMED_NOTICE,
};

const MIXED_IN_THE_ROOM: SameElementJudgement = {
    aim: "roomCrossing",
    aimDelayMs: null,
    aimMissed: null,
    crossing: { order: "oursFirst", path: "roomCrossing", dropReason: null },
    winners: { room: "mixed", document: "mixed", canvas: "mixed" },
    roomName: "Ours 1Peer 1",
    verdict: "mixed",
    notice: null,
};

const forcedLoss = (dropToNoticeMs: number, overrides: Partial<TryVerdict> = {}) =>
    verdict({
        scenario: "same-element-peer-first",
        local: "lostWithNotice",
        peer: "none",
        sameElement: PEER_WON_AND_TOLD,
        lostEdit: {
            outcome: "timed",
            dropToNoticeMs,
            gestureToNoticeMs: dropToNoticeMs + 40,
            uncertaintyMs: 1.5,
            noticeText: 'Your last edit of "Ship order" in order.bpmn was discarded.',
        },
        ...overrides,
    });

const oursFirst = (sameElement: SameElementJudgement = PEER_WON_AND_TOLD) =>
    verdict({
        scenario: "same-element-ours-first",
        local: "kept",
        peer: "none",
        sameElement: {
            ...sameElement,
            crossing: { order: "oursFirst", path: "roomCrossing", dropReason: null },
        },
        lostEdit: { outcome: "noDrop" },
    });

describe("tallyRun on the same element", () => {
    it("tallies crossings, winners, notices and the notice's delay", () => {
        const tally = tallyRun([
            forcedLoss(1_010),
            forcedLoss(1_030, {
                sameElement: {
                    ...PEER_WON_AND_TOLD,
                    notice: {
                        namesElement: false,
                        by: null,
                        namesTypedText: false,
                        namesOtherElements: false,
                    },
                    verdict: "peerWonSilently",
                },
            }),
            forcedLoss(0, { lostEdit: { outcome: "noNotice" }, local: "lostLogOnly" }),
            oursFirst(MIXED_IN_THE_ROOM),
        ]);
        const [peerFirst, ours] = tally.scenarios;
        expect(peerFirst.sameElement).toMatchObject({
            paths: { peerFirst: { hostMergeRefused: 3 } },
            dropReasons: { sameLines: 3 },
            verdicts: { peerFirst: { peerWonAndTold: 2, peerWonSilently: 1 } },
            winners: { room: { peers: 3 }, document: { peers: 3 }, canvas: { peers: 3 } },
        });
        expect(peerFirst.forcedLosses).toEqual({
            drops: 3,
            named: 1,
            unnamed: 1,
            withoutNotice: 1,
            namedBy: { nameBefore: 1 },
            namedOthersToo: 0,
            namedTypedText: 0,
            dropToNoticeMs: [1_010, 1_030],
            gestureToNoticeMs: [1_050, 1_070],
            clockUncertaintiesMs: [1.5, 1.5],
            clockUnusable: 0,
        });
        expect(ours.sameElement).toMatchObject({
            verdicts: { oursFirst: { mixed: 1 } },
            mixedNames: { oursFirst: ["Ours 1Peer 1"] },
        });
    });
});

describe("criterion 1", () => {
    const timedLosses = (count: number, ms = 1_050) =>
        Array.from({ length: count }, () => forcedLoss(ms));

    it("is met when every forced loss showed a named notice in time and nothing was lost silently", () => {
        const one = criterionNamed(
            criterionVerdicts(tallyRun(timedLosses(MIN_FORCED_LOSSES)), ALL_DETECTORS_SEE),
            1,
        );
        expect(one.status).toBe("met");
        expect(one.lines.join("\n")).toMatch(
            new RegExp(
                `notice after the drop: median 1050 ms, p95 1050 ms over ${MIN_FORCED_LOSSES} drops \\(threshold ${NOTICE_P95_PROPOSAL_MS} ms, a proposal\\)`,
            ),
        );
    });

    it.each([
        ["a silent loss elsewhere", [verdict({ scenario: "label-typing", local: "lostSilently" })]],
        [
            "a loss only our log names",
            [verdict({ scenario: "label-typing", local: "lostLogOnly" })],
        ],
        ["a forced loss without a notice", [forcedLoss(0, { lostEdit: { outcome: "noNotice" } })]],
        [
            "a notice that names nothing",
            [
                forcedLoss(1_000, {
                    sameElement: {
                        ...PEER_WON_AND_TOLD,
                        notice: {
                            namesElement: false,
                            by: null,
                            namesTypedText: false,
                            namesOtherElements: false,
                        },
                    },
                }),
            ],
        ],
        [
            "a notice that names elements not edited too",
            [
                forcedLoss(1_000, {
                    sameElement: {
                        ...PEER_WON_AND_TOLD,
                        notice: { ...NAMED_NOTICE, namesOtherElements: true },
                    },
                }),
            ],
        ],
        ["a p95 above the threshold", timedLosses(10, NOTICE_P95_PROPOSAL_MS + 1)],
    ])("is not met with %s", (_name, extra) => {
        const tally = tallyRun([...timedLosses(MIN_FORCED_LOSSES), ...extra]);
        expect(criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 1).status).toBe(
            "notMet",
        );
    });

    it("is not measured with fewer timed drops than needed", () => {
        const one = criterionNamed(
            criterionVerdicts(tallyRun(timedLosses(3)), ALL_DETECTORS_SEE),
            1,
        );
        expect(one.status).toBe("notMeasured");
        expect(one.lines.join("\n")).toMatch(
            new RegExp(`only 3 forced losses timed, ${MIN_FORCED_LOSSES} needed`),
        );
    });

    it("counts a notice that names elements not edited too, and says so", () => {
        const overNamed = forcedLoss(1_000, {
            sameElement: {
                ...PEER_WON_AND_TOLD,
                notice: { ...NAMED_NOTICE, namesOtherElements: true },
            },
        });
        const one = criterionNamed(
            criterionVerdicts(tallyRun([forcedLoss(1_000), overNamed]), ALL_DETECTORS_SEE),
            1,
        );
        expect(one.lines.join("\n")).toMatch(
            /2 with a notice naming the element \(by its name before 2; 1 naming elements not edited too\)/,
        );
    });

    it("is not measured where no scenario that forces a loss ran", () => {
        const one = criterionNamed(
            criterionVerdicts(tallyRun([oursFirst()]), ALL_DETECTORS_SEE),
            1,
        );
        expect(one.lines.join("\n")).toMatch(/no loss forced: same-element-peer-first not run/);
    });

    it("is not measured while the notice detector is blind", () => {
        const one = criterionNamed(
            criterionVerdicts(tallyRun(timedLosses(MIN_FORCED_LOSSES)), {
                ...ALL_DETECTORS_SEE,
                noticeDom: false,
            }),
            1,
        );
        expect(one.status).toBe("notMeasured");
    });
});

describe("criterion 3", () => {
    const crossings = (count: number, make: () => TryVerdict) =>
        Array.from({ length: count }, make);

    it("is met when the peer won and the user was told in enough crossings of both orders", () => {
        const tally = tallyRun([
            ...crossings(MIN_SAME_ELEMENT_CROSSINGS, () => forcedLoss(1_000)),
            ...crossings(MIN_SAME_ELEMENT_CROSSINGS, () => oursFirst()),
        ]);
        const three = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 3);
        expect(three.status).toBe("met");
    });

    it("is not met by one ours-first counterexample", () => {
        const tally = tallyRun([forcedLoss(1_000), oursFirst(MIXED_IN_THE_ROOM)]);
        const three = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 3);
        expect(three.status).toBe("notMet");
        expect(three.lines.join("\n")).toMatch(
            /ours first: 1 crossings: peer won and told 0, peer won silently 0, ours won 0, mixed 1 \("Ours 1Peer 1"\), split 0, both lost 0, element gone 0/,
        );
    });

    it.each([
        ["peerWonSilently", "peer won silently 1"],
        ["split", "split 1"],
        ["bothLost", "both lost 1"],
    ] as const)("is not met by one peer-first %s", (failing, counted) => {
        const tally = tallyRun([
            forcedLoss(1_000),
            forcedLoss(1_000, { sameElement: { ...PEER_WON_AND_TOLD, verdict: failing } }),
            oursFirst(),
        ]);
        const three = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 3);
        expect(three.status).toBe("notMet");
        expect(three.lines.join("\n")).toMatch(new RegExp(`peer first: 2 crossings: .*${counted}`));
    });

    it("is not met by our rename over the peer's", () => {
        const tally = tallyRun([
            verdict({
                scenario: "same-element-peer-first",
                local: "kept",
                sameElement: {
                    ...PEER_WON_AND_TOLD,
                    crossing: { order: "peerFirst", path: "oursOverPeer", dropReason: null },
                    winners: { room: "ours", document: "ours", canvas: "ours" },
                    verdict: "oursWon",
                    notice: null,
                },
            }),
        ]);
        const three = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 3);
        expect(three.status).toBe("notMet");
        expect(three.lines.join("\n")).toMatch(/peer first: 1 crossings: .*ours won 1/);
    });

    it("is not measured with too few crossings of an order", () => {
        const tally = tallyRun(crossings(MIN_SAME_ELEMENT_CROSSINGS, () => forcedLoss(1_000)));
        const three = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 3);
        expect(three.status).toBe("notMeasured");
        expect(three.lines.join("\n")).toMatch(/ours first: only 0 crossings/);
    });

    it("counts the tries that were no crossing apart, with the findings among them", () => {
        const tally = tallyRun([
            forcedLoss(1_000),
            verdict({
                scenario: "same-element-ours-first",
                sameElement: {
                    ...PEER_WON_AND_TOLD,
                    crossing: { order: "none", path: "neitherLanded", dropReason: null },
                    verdict: "notACrossing",
                },
            }),
        ]);
        const three = criterionNamed(criterionVerdicts(tally, ALL_DETECTORS_SEE), 3);
        expect(three.lines.join("\n")).toMatch(
            /no crossing: 1 tries \(neither name reached the document 1\)/,
        );
    });
});
