import type { DragDelta } from "./dragDelta";
import type { DropReason } from "./logLines";
import { msText } from "./milliseconds";
import type { NoticeKind } from "./noticeKinds";
import type { NoticeNamer } from "./noticeNaming";
import type { PanelTiming } from "./panelCrossing";
import { zeroEventUpperBound } from "./raceAim";
import type {
    CrossedOrder,
    CrossedPath,
    NameWinner,
    NoCrossingPath,
    RoomWinner,
    SameElementAim,
    SameElementVerdict,
} from "./sameElement";
import {
    CROSSED_ORDERS,
    CROSSING_VERDICTS,
    type CrossingVerdict,
    NAMED_BY_TEXT,
    NO_CROSSING_PATHS,
    ORDER_TEXT,
    PATH_TEXT,
    VERDICT_TEXT,
} from "./sameElementText";
import {
    type Criterion,
    forcesLoss,
    isSameElementScenario,
    isSaveScenario,
    SCENARIO_NAMES,
    type ScenarioName,
} from "./scenarioCatalog";
import { median, nearestRankPercentile } from "./statistics";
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

type Counts<Key extends string> = Partial<Record<Key, number>>;

/** The same-element tries of a scenario, for criterion 3. */
interface SameElementTally {
    paths: Record<CrossedOrder, Counts<CrossedPath>>;
    dropReasons: Counts<DropReason>;
    verdicts: Record<CrossedOrder, Counts<SameElementVerdict>>;
    /** Tries that were no crossing, by why. */
    noCrossing: Counts<NoCrossingPath>;
    winners: {
        room: Counts<RoomWinner>;
        document: Counts<RoomWinner>;
        canvas: Counts<NameWinner>;
    };
    aims: Counts<SameElementAim>;
    aimsMissed: Record<string, number>;
    /** A few mixed names the room held, as examples. */
    mixedNames: Partial<Record<CrossedOrder, string[]>>;
    /** The band aim's fire delay of the last try. */
    lastAimDelayMs: number | null;
}

/** The tries whose edit the host or the page dropped, for criterion 1. */
interface ForcedLossTally {
    drops: number;
    named: number;
    /** Of the named: the notice named elements the edit did not change too. */
    namedOthersToo: number;
    /** A notice showed, but it named neither the element's names nor its id. */
    unnamed: number;
    withoutNotice: number;
    namedBy: Counts<NoticeNamer>;
    namedTypedText: number;
    dropToNoticeMs: number[];
    gestureToNoticeMs: number[];
    clockUncertaintiesMs: number[];
    clockUnusable: number;
}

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
    durationMs: number;
}

export interface RunTally {
    readonly scenarios: readonly ScenarioTally[];
}

function emptyForcedLossTally(): ForcedLossTally {
    return {
        drops: 0,
        named: 0,
        namedOthersToo: 0,
        unnamed: 0,
        withoutNotice: 0,
        namedBy: {},
        namedTypedText: 0,
        dropToNoticeMs: [],
        gestureToNoticeMs: [],
        clockUncertaintiesMs: [],
        clockUnusable: 0,
    };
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
        sameElement: {
            paths: { peerFirst: {}, oursFirst: {} },
            dropReasons: {},
            verdicts: { peerFirst: {}, oursFirst: {} },
            noCrossing: {},
            winners: { room: {}, document: {}, canvas: {} },
            aims: {},
            aimsMissed: {},
            mixedNames: {},
            lastAimDelayMs: null,
        },
        forcedLosses: emptyForcedLossTally(),
        durationMs: 0,
    };
}

function bump<Key extends string>(counts: Partial<Record<Key, number>>, key: Key): void {
    counts[key] = (counts[key] ?? 0) + 1;
}

const MIXED_NAME_EXAMPLES = 3;

function addSameElement(tally: SameElementTally, { sameElement }: TryVerdict): void {
    if (sameElement === null) return;
    const { crossing, winners, verdict, aim } = sameElement;
    bump(tally.aims, aim);
    if (sameElement.aimDelayMs !== null) tally.lastAimDelayMs = sameElement.aimDelayMs;
    if (sameElement.aimMissed !== null) bump(tally.aimsMissed, sameElement.aimMissed);
    bump(tally.winners.room, winners.room);
    bump(tally.winners.document, winners.document);
    bump(tally.winners.canvas, winners.canvas);
    if (crossing.order === "none") {
        bump(tally.noCrossing, crossing.path);
        return;
    }
    bump(tally.paths[crossing.order], crossing.path);
    if (crossing.dropReason !== null) bump(tally.dropReasons, crossing.dropReason);
    bump(tally.verdicts[crossing.order], verdict);
    const examples = (tally.mixedNames[crossing.order] ??= []);
    const { roomName } = sameElement;
    if (
        winners.room === "mixed" &&
        roomName !== null &&
        examples.length < MIXED_NAME_EXAMPLES &&
        !examples.includes(roomName)
    ) {
        examples.push(roomName);
    }
}

function addForcedLoss(tally: ForcedLossTally, { lostEdit, sameElement }: TryVerdict): void {
    if (lostEdit === null || lostEdit.outcome === "noDrop") return;
    tally.drops += 1;
    if (lostEdit.outcome === "timed") {
        tally.dropToNoticeMs.push(lostEdit.dropToNoticeMs);
        tally.gestureToNoticeMs.push(lostEdit.gestureToNoticeMs);
        tally.clockUncertaintiesMs.push(lostEdit.uncertaintyMs);
    }
    if (lostEdit.outcome === "clockUnusable") tally.clockUnusable += 1;
    const notice = sameElement?.notice ?? null;
    if (lostEdit.outcome === "noNotice" || notice === null) {
        tally.withoutNotice += 1;
    } else if (notice.namesElement && notice.by !== null) {
        tally.named += 1;
        if (notice.namesOtherElements) tally.namedOthersToo += 1;
        bump(tally.namedBy, notice.by);
        if (notice.namesTypedText) tally.namedTypedText += 1;
    } else {
        tally.unnamed += 1;
    }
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

export type CriterionStatus = "met" | "notMet" | "notMeasured";

export interface CriterionVerdict {
    readonly criterion: Criterion;
    readonly status: CriterionStatus;
    readonly lines: readonly string[];
}

const sum = (tallies: readonly ScenarioTally[], pick: (tally: ScenarioTally) => number) =>
    tallies.reduce((total, tally) => total + pick(tally), 0);

const percent = (share: number) => `${Math.round(share * 1000) / 10} %`;

/** "At least 100 tries in the band" of the soak's brief: band hits, not aimed tries. */
export const MIN_BAND_HITS = 100;

/** Forced losses whose notice was timed before criterion 1 can read "met". */
export const MIN_FORCED_LOSSES = 100;

/** Crossings of each order before criterion 3 can read "met". */
export const MIN_SAME_ELEMENT_CROSSINGS = 100;

/**
 * #2008 asks for a notice "about 1 s after the drop", but the core alone waits
 * NOTICE_DELAY_MS = 1000 ms, so "within 1 s" can never hold. A proposal until
 * #2008 decides the threshold.
 */
export const NOTICE_P95_PROPOSAL_MS = 1_200;

/** A try that failed in the harness may have hidden anything, so no criterion is met past it. */
function harnessGaps(tally: RunTally): string[] {
    const errors = sum(tally.scenarios, (scenario) => scenario.harnessErrors);
    return errors > 0 ? [`${errors} tries failed in the harness`] : [];
}

function statusOf(failed: boolean, gaps: readonly string[]): CriterionStatus {
    return failed ? "notMet" : gaps.length > 0 ? "notMeasured" : "met";
}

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

function timingText(label: string, samples: readonly number[]): string {
    return `${label}: median ${msText(median(samples))}, p95 ${msText(nearestRankPercentile(samples, 0.95))}`;
}

function mergedForcedLosses(scenarios: readonly ScenarioTally[]): ForcedLossTally {
    const merged = emptyForcedLossTally();
    for (const { forcedLosses } of scenarios) {
        merged.drops += forcedLosses.drops;
        merged.named += forcedLosses.named;
        merged.namedOthersToo += forcedLosses.namedOthersToo;
        merged.unnamed += forcedLosses.unnamed;
        merged.withoutNotice += forcedLosses.withoutNotice;
        merged.namedTypedText += forcedLosses.namedTypedText;
        merged.clockUnusable += forcedLosses.clockUnusable;
        merged.dropToNoticeMs.push(...forcedLosses.dropToNoticeMs);
        merged.gestureToNoticeMs.push(...forcedLosses.gestureToNoticeMs);
        merged.clockUncertaintiesMs.push(...forcedLosses.clockUncertaintiesMs);
        for (const [by, count] of Object.entries(forcedLosses.namedBy) as [NoticeNamer, number][]) {
            merged.namedBy[by] = (merged.namedBy[by] ?? 0) + count;
        }
    }
    return merged;
}

const LOSS_FORCING_SCENARIOS = SCENARIO_NAMES.filter(forcesLoss);

/** Every forced loss gets a notice naming the element, in time; no loss anywhere goes without one. */
function criterionOne(tally: RunTally, detectors: DetectorCheck): CriterionVerdict {
    const losses = mergedForcedLosses(tally.scenarios);
    const logOnly = sum(tally.scenarios, (scenario) => scenario.lostLogOnly);
    const silent = sum(tally.scenarios, (scenario) => scenario.lostSilently);
    const timed = losses.dropToNoticeMs;
    const p95 = nearestRankPercentile(timed, 0.95);
    const namedBy = (Object.entries(losses.namedBy) as [NoticeNamer, number][])
        .map(([by, count]) => `${NAMED_BY_TEXT[by]} ${count}`)
        .join(", ");
    const naming = [
        ...(namedBy ? [`by ${namedBy}`] : []),
        `${losses.namedOthersToo} naming elements not edited too`,
    ].join("; ");
    const lines = [
        `forced losses: ${losses.drops} drops: ${losses.named} with a notice naming the element (${naming}), ${losses.unnamed} with a notice that names nothing, ${losses.withoutNotice} without a notice`,
        ...(timed.length > 0
            ? [
                  `${timingText("notice after the drop", timed)} over ${timed.length} drops (threshold ${NOTICE_P95_PROPOSAL_MS} ms, a proposal); clock ± ${msText(median(losses.clockUncertaintiesMs))} (median)`,
                  timingText("notice after the gesture", losses.gestureToNoticeMs),
              ]
            : []),
        `lost without a notice in all scenarios: ${logOnly + silent} (${logOnly} in our log only)`,
    ];
    const gaps: string[] = [];
    const forcing = tally.scenarios.filter(({ scenario }) => forcesLoss(scenario));
    if (sum(forcing, (scenario) => scenario.tries) === 0) {
        gaps.push(`no loss forced: ${LOSS_FORCING_SCENARIOS.join(", ")} not run`);
    } else if (timed.length < MIN_FORCED_LOSSES) {
        gaps.push(`only ${timed.length} forced losses timed, ${MIN_FORCED_LOSSES} needed`);
    }
    if (losses.clockUnusable > 0) {
        gaps.push(
            `${losses.clockUnusable} drops not timed: the clocks put the notice before the drop`,
        );
    }
    if (!detectors.noticeDom) gaps.push("notice detector blind");
    gaps.push(...harnessGaps(tally));
    const failed =
        logOnly + silent + losses.unnamed + losses.namedOthersToo + losses.withoutNotice > 0 ||
        (p95 !== null && p95 > NOTICE_P95_PROPOSAL_MS);
    return {
        criterion: 1,
        status: statusOf(failed, gaps),
        lines: [...lines, ...gaps.map((gap) => `not measured: ${gap}`)],
    };
}

/** The same element: in every crossing the peer wins everywhere and the user is told. */
function criterionThree(tally: RunTally): CriterionVerdict {
    const sameElement = tally.scenarios.filter(({ scenario }) => isSameElementScenario(scenario));
    const lines: string[] = [];
    const gaps: string[] = [];
    let failed = false;
    for (const order of CROSSED_ORDERS) {
        const counts = (verdict: CrossingVerdict) =>
            sum(sameElement, ({ sameElement: tallied }) => tallied.verdicts[order][verdict] ?? 0);
        const crossings = sum(sameElement, ({ sameElement: tallied }) =>
            Object.values(tallied.verdicts[order]).reduce(
                (total, count) => total + (count ?? 0),
                0,
            ),
        );
        const mixedNames = sameElement.flatMap(
            ({ sameElement: tallied }) => tallied.mixedNames[order] ?? [],
        );
        const verdicts = CROSSING_VERDICTS.map(
            (verdict) =>
                `${VERDICT_TEXT[verdict]} ${counts(verdict)}${verdict === "mixed" && mixedNames.length > 0 ? ` (${mixedNames.map((name) => JSON.stringify(name)).join(", ")})` : ""}`,
        );
        lines.push(`${ORDER_TEXT[order]}: ${crossings} crossings: ${verdicts.join(", ")}`);
        if (crossings > counts("peerWonAndTold")) failed = true;
        if (sameElement.length > 0 && crossings < MIN_SAME_ELEMENT_CROSSINGS) {
            gaps.push(
                `${ORDER_TEXT[order]}: only ${crossings} crossings, ${MIN_SAME_ELEMENT_CROSSINGS} needed`,
            );
        }
    }
    const noCrossing = NO_CROSSING_PATHS.map((path) => ({
        path,
        count: sum(sameElement, ({ sameElement: tallied }) => tallied.noCrossing[path] ?? 0),
    })).filter(({ count }) => count > 0);
    if (noCrossing.length > 0) {
        const total = noCrossing.reduce((all, { count }) => all + count, 0);
        lines.push(
            `no crossing: ${total} tries (${noCrossing.map(({ path, count }) => `${PATH_TEXT[path]} ${count}`).join(", ")})`,
        );
    }
    if (sameElement.length === 0) gaps.push("same element not run");
    gaps.push(...harnessGaps(tally));
    return {
        criterion: 3,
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
