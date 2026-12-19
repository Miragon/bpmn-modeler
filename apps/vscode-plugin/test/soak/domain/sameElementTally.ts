// The same element's tallies, for criteria 1 and 3: crossings, winners and
// the notices of forced losses.

import type { DropReason } from "./logLines";
import type { NoticeNamer } from "./noticeNaming";
import type {
    CrossedOrder,
    CrossedPath,
    NameWinner,
    NoCrossingPath,
    RoomWinner,
    SameElementAim,
    SameElementVerdict,
} from "./sameElement";
import type { TryVerdict } from "./tryClassification";

type Counts<Key extends string> = Partial<Record<Key, number>>;

/** The same-element tries of a scenario, for criterion 3. */
export interface SameElementTally {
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
export interface ForcedLossTally {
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

export function emptySameElementTally(): SameElementTally {
    return {
        paths: { peerFirst: {}, oursFirst: {} },
        dropReasons: {},
        verdicts: { peerFirst: {}, oursFirst: {} },
        noCrossing: {},
        winners: { room: {}, document: {}, canvas: {} },
        aims: {},
        aimsMissed: {},
        mixedNames: {},
        lastAimDelayMs: null,
    };
}

export function emptyForcedLossTally(): ForcedLossTally {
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

function bump<Key extends string>(counts: Partial<Record<Key, number>>, key: Key): void {
    counts[key] = (counts[key] ?? 0) + 1;
}

const MIXED_NAME_EXAMPLES = 3;

export function addSameElement(tally: SameElementTally, { sameElement }: TryVerdict): void {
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

export function addForcedLoss(tally: ForcedLossTally, { lostEdit, sameElement }: TryVerdict): void {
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

export function mergedForcedLosses(tallies: readonly ForcedLossTally[]): ForcedLossTally {
    const merged = emptyForcedLossTally();
    for (const forcedLosses of tallies) {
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
