import { isDiagramText, nameIn } from "./bpmnTextFacts";
import type { DropReason, OurDroppedEdit } from "./logLines";
import type { NoticeNaming } from "./noticeNaming";

export interface SameElementNames {
    readonly before: string;
    readonly ours: string;
    readonly peers: string;
}

export type NameWinner = "ours" | "peers" | "before" | "mixed" | "missing";
export type RoomWinner = NameWinner | "unreadable";

export interface SameElementWinners {
    readonly room: RoomWinner;
    readonly document: RoomWinner;
    readonly canvas: NameWinner;
}

export type SameElementAim = "throttleHeld" | "roomCrossing" | "vsCodeBand";
type CrossingOrder = "peerFirst" | "oursFirst" | "none";
export type CrossingPath =
    | "hostMergeRefused"
    | "vsCodeRefusedOurs"
    | "pageLabelLoss"
    | "designIqRefused"
    | "roomCrossing"
    | "designIqApplyWindow"
    | "sequentialOursThenPeer"
    | "oursOverPeer"
    | "lostUnexplained"
    | "aimMissed"
    | "notMade";

export interface Crossing {
    readonly order: CrossingOrder;
    readonly path: CrossingPath;
    readonly dropReason: DropReason | null;
}

export interface CrossingEvidence {
    readonly aim: SameElementAim;
    readonly aimMissed: string | null;
    readonly made: boolean;
    readonly drop: OurDroppedEdit | null;
    readonly ourWriteRefused: boolean;
    readonly designIqRefusals: number;
    readonly documentNames: readonly NameWinner[];
    readonly peerSawOurs: boolean;
    readonly editorOpenAtEnter: boolean;
    readonly peerShownBeforeEnter: boolean | null;
}

export type SameElementVerdict =
    "peerWonAndTold" | "peerWonSilently" | "oursWon" | "mixed" | "split" | "notACrossing";

export function winnerOf(name: string | null, names: SameElementNames): NameWinner {
    if (name === null) return "missing";
    if (name === names.ours) return "ours";
    if (name === names.peers) return "peers";
    return name === names.before ? "before" : "mixed";
}

/** The canvas wraps a label into lines, so it is compared without whitespace. */
export function drawnWinnerOf(label: string | null, names: SameElementNames): NameWinner {
    if (label === null) return "missing";
    const squash = (text: string) => text.replace(/\s+/g, "");
    const squashed = {
        before: squash(names.before),
        ours: squash(names.ours),
        peers: squash(names.peers),
    };
    return winnerOf(squash(label), squashed);
}

export function roomWinnerOf(text: string, elementId: string, names: SameElementNames): RoomWinner {
    return isDiagramText(text) ? winnerOf(nameIn(text, elementId), names) : "unreadable";
}

/** The element's names as the document took them in turn, a repeat in a row once. */
export function documentNamesOf(
    texts: readonly { readonly text: string }[],
    elementId: string,
    names: SameElementNames,
): NameWinner[] {
    const taken: NameWinner[] = [];
    for (const { text } of texts) {
        const winner = winnerOf(nameIn(text, elementId), names);
        if (taken[taken.length - 1] !== winner) taken.push(winner);
    }
    return taken;
}

/** Our name reached the document at some point: criterion 3 judges what became of it, not criterion 1. */
export function oursReachedDocument(documentNames: readonly NameWinner[]): boolean {
    return documentNames.includes("ours");
}

const crossing = (
    order: CrossingOrder,
    path: CrossingPath,
    dropReason: DropReason | null = null,
): Crossing => ({ order, path, dropReason });

/**
 * Which change landed first and by which path. A drop of ours means the
 * peer's change was there first; our name first in the document means ours
 * was, unless the peer wrote on a room that already held it.
 */
export function crossingOf(evidence: CrossingEvidence): Crossing {
    if (evidence.aimMissed !== null) return crossing("none", "aimMissed");
    if (!evidence.made) return crossing("none", "notMade");
    const { drop, documentNames } = evidence;
    const oursReached = oursReachedDocument(documentNames);
    if (drop?.source === "host") {
        return crossing(
            "peerFirst",
            evidence.ourWriteRefused ? "vsCodeRefusedOurs" : "hostMergeRefused",
            drop.reason,
        );
    }
    const peerDrawnFirst = !evidence.editorOpenAtEnter || evidence.peerShownBeforeEnter === true;
    if (drop?.source === "page" && !oursReached && peerDrawnFirst) {
        return crossing("peerFirst", "pageLabelLoss");
    }
    if (evidence.peerSawOurs) return crossing("none", "sequentialOursThenPeer");
    const first = documentNames.find((name) => name === "ours" || name === "peers");
    if (first === "ours") {
        if (evidence.designIqRefusals > 0) return crossing("oursFirst", "designIqRefused");
        return evidence.aim === "roomCrossing"
            ? crossing("oursFirst", "roomCrossing")
            : crossing("oursFirst", "designIqApplyWindow");
    }
    return oursReached ? crossing("none", "oursOverPeer") : crossing("none", "lostUnexplained");
}

/** Criterion 3 holds for a crossing only when the peer wins in every view and a notice names the element. */
export function sameElementVerdict(
    { order }: Crossing,
    { room, document, canvas }: SameElementWinners,
    notice: NoticeNaming | null,
): SameElementVerdict {
    if (order === "none") return "notACrossing";
    if (room !== document || document !== canvas) return "split";
    if (room === "peers") return notice?.namesElement ? "peerWonAndTold" : "peerWonSilently";
    if (room === "ours") return "oursWon";
    return room === "mixed" ? "mixed" : "split";
}
