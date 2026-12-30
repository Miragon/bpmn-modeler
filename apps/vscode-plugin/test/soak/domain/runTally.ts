import { type CriterionVerdict, harnessGaps, statusOf, sum } from "./criterionVerdict";
import type { DragDelta } from "./dragDelta";
import { addMergeCost, emptyMergeCostTally, type MergeCostTally } from "./mergeCostTally";
import type { NoticeKind } from "./noticeKinds";
import type { PanelTiming } from "./panelCrossing";
import { zeroEventUpperBound } from "./raceAim";
import { criterionOne, criterionThree } from "./sameElementCriteria";
import {
    addForcedLoss,
    addSameElement,
    emptyForcedLossTally,
    emptySameElementTally,
    type ForcedLossTally,
    type SameElementTally,
} from "./sameElementTally";
import { isSaveScenario, type ScenarioName } from "./scenarioCatalog";
import type {
    OwnEditUndoOutcome,
    TryVerdict,
    UndoAfterPeerOutcome,
    UndoProof,
} from "./tryClassification";

/** Whether each detector saw the event the soak caused on purpose before the tries. */
export interface DetectorCheck {
    readonly refusalLog: boolean;
    readonly noticeDom: boolean;
    readonly saveErrorLog: boolean;
}

export const ALL_DETECTORS_SEE: DetectorCheck = {
    refusalLog: true,
    noticeDom: true,
    saveErrorLog: true,
};

export interface ScenarioTally {
    readonly scenario: ScenarioName;
    /** Tries the harness completed; harness errors are counted apart. */
    tries: number;
    harnessErrors: number;
    notMade: number;
    /** Tries that made a local edit that should reach the room. */
    localEdits: number;
    kept: number;
    lostWithNotice: number;
    /** Lost without a notice, with a warning in our log. */
    lostLogOnly: number;
    /** Lost without a notice or a log line. */
    lostSilently: number;
    peerChanges: number;
    peerReverted: number;
    diverged: number;
    wedged: number;
    followUpLost: number;
    followUpFailed: number;
    blankCanvases: number;
    /** Tries that kept at least one overlay. */
    stuckOverlays: number;
    overlayMarkers: Record<string, number>;
    saveErrors: number;
    fileModifiedSince: number;
    tabsLeftDirty: number;
    /** designIQ's saves after the follow-up drag, outside the try's window. */
    followUpFileModifiedSince: number;
    followUpTabsLeftDirty: number;
    /** By reason. */
    uncleanStarts: Record<string, number>;
    /** Tries that started on a document or tab the previous try left dirty. */
    dirtyStarts: number;
    refusals: { total: number; ours: number; designIq: number };
    bandHits: number;
    bandHitReverts: number;
    offsetsMs: number[];
    undo: Record<UndoAfterPeerOutcome, number>;
    undoAfterOwnEdit: Record<OwnEditUndoOutcome, number>;
    undoProof: Record<UndoProof, number>;
    /** Per try the peer's change was waited for: its shown time, `null` when not shown within the wait. */
    peerShownSamples: (number | null)[];
    /** Drawn, but the page's clock could not time it. */
    peerShownUntimed: number;
    /** Per timed try: how far the page's clock could be off, ± ms. */
    clockUncertaintiesMs: number[];
    panelTimings: Record<PanelTiming, number>;
    dragDeltas: Record<DragDelta, number>;
    noticesByKind: Partial<Record<NoticeKind, number>>;
    noticeTexts: { text: string; count: number }[];
    pageErrors: number;
    findings: Record<string, number>;
    sameElement: SameElementTally;
    forcedLosses: ForcedLossTally;
    mergeCost: MergeCostTally;
    durationMs: number;
}

export interface RunTally {
    readonly scenarios: readonly ScenarioTally[];
}

function emptyTally(scenario: ScenarioName): ScenarioTally {
    return {
        scenario,
        tries: 0,
        harnessErrors: 0,
        notMade: 0,
        localEdits: 0,
        kept: 0,
        lostWithNotice: 0,
        lostLogOnly: 0,
        lostSilently: 0,
        peerChanges: 0,
        peerReverted: 0,
        diverged: 0,
        wedged: 0,
        followUpLost: 0,
        followUpFailed: 0,
        blankCanvases: 0,
        stuckOverlays: 0,
        overlayMarkers: {},
        saveErrors: 0,
        fileModifiedSince: 0,
        tabsLeftDirty: 0,
        followUpFileModifiedSince: 0,
        followUpTabsLeftDirty: 0,
        uncleanStarts: {},
        dirtyStarts: 0,
        refusals: { total: 0, ours: 0, designIq: 0 },
        bandHits: 0,
        bandHitReverts: 0,
        offsetsMs: [],
        undo: {
            localUndone: 0,
            peerReverted: 0,
            both: 0,
            cleared: 0,
            lost: 0,
            localNotInRoom: 0,
        },
        undoAfterOwnEdit: {
            localUndone: 0,
            peerReverted: 0,
            both: 0,
            nothing: 0,
            localNotInRoom: 0,
        },
        undoProof: { arrived: 0, silent: 0, notJudged: 0 },
        peerShownSamples: [],
        peerShownUntimed: 0,
        clockUncertaintiesMs: [],
        panelTimings: {
            crossedFieldKept: 0,
            crossedFieldReplaced: 0,
            committedBeforePeer: 0,
            peerBeforeTyped: 0,
            notShown: 0,
        },
        dragDeltas: {
            asDragged: 0,
            partial: 0,
            overshot: 0,
            reversed: 0,
            offAxis: 0,
            notMoved: 0,
        },
        noticesByKind: {},
        noticeTexts: [],
        pageErrors: 0,
        findings: {},
        sameElement: emptySameElementTally(),
        forcedLosses: emptyForcedLossTally(),
        mergeCost: emptyMergeCostTally(),
        durationMs: 0,
    };
}

function add(tally: ScenarioTally, verdict: TryVerdict): void {
    tally.durationMs += verdict.durationMs;
    // Seen before the act, so a try that then failed in the harness still tells it.
    if (verdict.uncleanStart !== null) {
        const { reason, leftDirty } = verdict.uncleanStart;
        tally.uncleanStarts[reason] = (tally.uncleanStarts[reason] ?? 0) + 1;
        if (leftDirty) tally.dirtyStarts += 1;
    }
    if (verdict.harnessError !== null) {
        tally.harnessErrors += 1;
        return;
    }
    tally.tries += 1;
    if (verdict.local === "notMade") tally.notMade += 1;
    else if (verdict.local !== "none") tally.localEdits += 1;
    if (verdict.local === "kept") tally.kept += 1;
    if (verdict.local === "lostWithNotice") tally.lostWithNotice += 1;
    if (verdict.local === "lostLogOnly") tally.lostLogOnly += 1;
    if (verdict.local === "lostSilently") tally.lostSilently += 1;
    if (verdict.peer !== "none") tally.peerChanges += 1;
    if (verdict.peer === "reverted") tally.peerReverted += 1;
    if (verdict.diverged) tally.diverged += 1;
    if (verdict.wedged) tally.wedged += 1;
    if (verdict.followUpLost) tally.followUpLost += 1;
    if (verdict.followUpFailed) tally.followUpFailed += 1;
    if (verdict.blankCanvas) tally.blankCanvases += 1;
    if (verdict.stuckOverlays.length > 0) tally.stuckOverlays += 1;
    for (const marker of verdict.stuckOverlays) {
        tally.overlayMarkers[marker] = (tally.overlayMarkers[marker] ?? 0) + 1;
    }
    tally.saveErrors += verdict.saveErrors;
    tally.fileModifiedSince += verdict.fileModifiedSince;
    if (verdict.tabLeftDirty) tally.tabsLeftDirty += 1;
    if (verdict.afterFollowUp !== null) {
        tally.followUpFileModifiedSince += verdict.afterFollowUp.fileModifiedSince;
        if (verdict.afterFollowUp.leftDirty) tally.followUpTabsLeftDirty += 1;
    }
    tally.refusals.total += verdict.refusals.total;
    tally.refusals.ours += verdict.refusals.ours;
    tally.refusals.designIq += verdict.refusals.designIq;
    if (verdict.band === "hit") {
        tally.bandHits += 1;
        if (verdict.peer === "reverted") tally.bandHitReverts += 1;
    }
    if (verdict.offsetMs !== null) tally.offsetsMs.push(verdict.offsetMs);
    if (verdict.undo !== null) tally.undo[verdict.undo] += 1;
    if (verdict.undoAfterOwnEdit !== null) tally.undoAfterOwnEdit[verdict.undoAfterOwnEdit] += 1;
    if (verdict.undoProof !== null) tally.undoProof[verdict.undoProof] += 1;
    if (verdict.peerShown === "shown") tally.peerShownSamples.push(verdict.peerShownMs);
    if (verdict.peerShown === "shown" && verdict.peerShownClockUncertaintyMs !== null) {
        tally.clockUncertaintiesMs.push(verdict.peerShownClockUncertaintyMs);
    }
    if (verdict.peerShown === "notShown") tally.peerShownSamples.push(null);
    if (verdict.peerShown === "clockUnusable") tally.peerShownUntimed += 1;
    if (verdict.panelTiming !== null) tally.panelTimings[verdict.panelTiming] += 1;
    if (verdict.dragDelta !== null) tally.dragDeltas[verdict.dragDelta] += 1;
    for (const { kind, text } of verdict.notices) {
        tally.noticesByKind[kind] = (tally.noticesByKind[kind] ?? 0) + 1;
        const known = tally.noticeTexts.find((entry) => entry.text === text);
        if (known) known.count += 1;
        else tally.noticeTexts.push({ text, count: 1 });
    }
    tally.pageErrors += verdict.pageErrors;
    for (const finding of verdict.findings) {
        tally.findings[finding] = (tally.findings[finding] ?? 0) + 1;
    }
    addSameElement(tally.sameElement, verdict);
    addForcedLoss(tally.forcedLosses, verdict);
    addMergeCost(tally.mergeCost, verdict);
}

export function tallyRun(verdicts: readonly TryVerdict[]): RunTally {
    const scenarios: ScenarioTally[] = [];
    for (const verdict of verdicts) {
        let tally = scenarios.find(({ scenario }) => scenario === verdict.scenario);
        if (!tally) {
            tally = emptyTally(verdict.scenario);
            scenarios.push(tally);
        }
        add(tally, verdict);
    }
    return { scenarios };
}

const percent = (share: number) => `${Math.round(share * 1000) / 10} %`;

/** "At least 100 tries in the band" of the soak's brief: band hits, not aimed tries. */
export const MIN_BAND_HITS = 100;

function criterionFour(tally: RunTally, detectors: DetectorCheck): CriterionVerdict {
    const race = tally.scenarios.find(({ scenario }) => scenario === "race-band");
    const undo = tally.scenarios.find(({ scenario }) => scenario === "undo-after-peer");
    const elsewhere = tally.scenarios.filter(
        ({ scenario }) => scenario !== "race-band" && scenario !== "undo-after-peer",
    );
    const lines: string[] = [];
    const gaps: string[] = [];
    if (!race || race.tries === 0) {
        gaps.push("race band not run");
    } else if (!detectors.refusalLog) {
        gaps.push("race band: refusal detector blind, so a band hit cannot be told");
    } else if (race.bandHits === 0) {
        gaps.push(`race band not reached: 0 designIQ refusals in ${race.tries} aimed tries`);
    } else {
        const bound = zeroEventUpperBound(race.bandHits);
        lines.push(
            race.bandHitReverts > 0
                ? `race band: ${race.bandHitReverts} of ${race.bandHits} designIQ band hits reverted the peer's change`
                : `race band: 0 of ${race.bandHits} designIQ band hits reverted (95 % upper bound ${percent(bound ?? 1)})`,
        );
        if (race.bandHits < MIN_BAND_HITS) {
            gaps.push(
                `race band: only ${race.bandHits} designIQ band hits, ${MIN_BAND_HITS} needed`,
            );
        }
    }
    if (race && race.peerReverted > race.bandHitReverts) {
        lines.push(
            `race band: ${race.peerReverted - race.bandHitReverts} more reverts outside the band`,
        );
    }
    if (!undo || undo.tries === 0) gaps.push("Ctrl+Z not run");
    else {
        const { arrived, silent, notJudged } = undo.undoProof;
        lines.push(
            `Ctrl+Z: ${undo.peerReverted} of ${undo.tries} tries reverted the peer's change`,
            `Ctrl+Z: both keys shown to reach the editor in ${arrived} of ${undo.tries} tries`,
            `Ctrl+Z after our own edit: ${undo.undoAfterOwnEdit.localUndone} of ${undo.tries} tries undid it and kept the peer's change`,
        );
        if (silent > 0) {
            gaps.push(
                `Ctrl+Z showed no sign of reaching the editor in ${silent} of ${undo.tries} tries (no reset hint after the peer's change, or nothing undone after our own edit), so they do not show that Ctrl+Z keeps the peer's change`,
            );
        }
        if (notJudged > 0) {
            gaps.push(
                `our edit was not in the room before a Ctrl+Z in ${notJudged} of ${undo.tries} tries, so their keys cannot be shown to arrive`,
            );
        }
    }
    const otherReverts = sum(elsewhere, (scenario) => scenario.peerReverted);
    if (otherReverts > 0) lines.push(`${otherReverts} reverts in the other scenarios`);
    gaps.push(...harnessGaps(tally));
    const reverts = sum(tally.scenarios, (scenario) => scenario.peerReverted);
    return {
        criterion: 4,
        status: statusOf(reverts > 0, gaps),
        lines: [...lines, ...gaps.map((gap) => `not measured: ${gap}`)],
    };
}

function criterionFive(tally: RunTally): CriterionVerdict {
    const tries = sum(tally.scenarios, (scenario) => scenario.tries);
    const wedged = sum(tally.scenarios, (scenario) => scenario.wedged);
    const blank = sum(tally.scenarios, (scenario) => scenario.blankCanvases);
    const stuck = sum(tally.scenarios, (scenario) => scenario.stuckOverlays);
    const notProbed = sum(tally.scenarios, (scenario) => scenario.followUpFailed);
    if (tries === 0) {
        return { criterion: 5, status: "notMeasured", lines: ["not measured: no try completed"] };
    }
    const gaps = [
        ...(notProbed > 0
            ? [`wedge not probed in ${notProbed} tries: the follow-up drag could not be made`]
            : []),
        ...harnessGaps(tally),
    ];
    return {
        criterion: 5,
        status: statusOf(wedged + blank + stuck > 0, gaps),
        lines: [
            `${wedged} wedged, ${blank} blank canvases, ${stuck} tries with stuck overlays in ${tries} tries`,
            "wedge: probed by one follow-up drag per try",
            ...gaps.map((gap) => `not measured: ${gap}`),
        ],
    };
}

function criterionSeven(tally: RunTally, detectors: DetectorCheck): CriterionVerdict {
    const saves = tally.scenarios.filter(({ scenario }) => isSaveScenario(scenario));
    const total = (pick: (scenario: ScenarioTally) => number) => sum(tally.scenarios, pick);
    const fileModifiedSince = total((scenario) => scenario.fileModifiedSince);
    const dirty = total((scenario) => scenario.tabsLeftDirty);
    const followUpFileModifiedSince = total((scenario) => scenario.followUpFileModifiedSince);
    const followUpDirty = total((scenario) => scenario.followUpTabsLeftDirty);
    const dirtyStarts = total((scenario) => scenario.dirtyStarts);
    const lines = [
        `${fileModifiedSince} "File Modified Since", ${dirty} tries left the tab dirty`,
        `after the follow-up drag: ${followUpFileModifiedSince} "File Modified Since", ${followUpDirty} tries left the tab dirty`,
        `${dirtyStarts} tries started on a tab the previous try left dirty`,
    ];
    const gaps: string[] = [];
    if (sum(saves, (scenario) => scenario.tries) === 0) gaps.push("save not run");
    if (!detectors.saveErrorLog) gaps.push("save-error detector blind");
    gaps.push(...harnessGaps(tally));
    const failed =
        fileModifiedSince + dirty + followUpFileModifiedSince + followUpDirty + dirtyStarts > 0;
    return {
        criterion: 7,
        status: statusOf(failed, gaps),
        lines: [...lines, ...gaps.map((gap) => `not measured: ${gap}`)],
    };
}

/** Criteria 1, 3, 4, 5 and 7 of "usable"; "not measured" where the run cannot tell. */
export function criterionVerdicts(
    tally: RunTally,
    detectors: DetectorCheck,
): readonly CriterionVerdict[] {
    return [
        criterionOne(tally, detectors),
        criterionThree(tally),
        criterionFour(tally, detectors),
        criterionFive(tally),
        criterionSeven(tally, detectors),
    ];
}
