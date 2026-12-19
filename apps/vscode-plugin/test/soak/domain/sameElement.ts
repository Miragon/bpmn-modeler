import { isDiagramText, nameIn } from "./bpmnTextFacts";
import type { DropReason, OurDroppedEdit } from "./logLines";
import type { NoticeNaming } from "./noticeNaming";
import { sameLabel } from "./sameLabel";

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
export type CrossedOrder = "peerFirst" | "oursFirst";
/** Why a try was no crossing of the two renames. */
export type NoCrossingPath = "aimMissed" | "notMade" | "sequentialOursThenPeer" | "neitherLanded";
export type CrossedPath =
    | "hostMergeRefused"
    | "vsCodeRefusedOurs"
    | "pageLabelLoss"
    | "designIqRefused"
    | "roomCrossing"
    | "bandWithoutRefusal"
    | "peerLate"
    | "oursOverPeer"
    | "lostUnexplained";
export type CrossingPath = NoCrossingPath | CrossedPath;

export type Crossing =
    | { readonly order: "none"; readonly path: NoCrossingPath; readonly dropReason: null }
    | {
          readonly order: CrossedOrder;
          readonly path: CrossedPath;
          readonly dropReason: DropReason | null;
      };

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
    | "peerWonAndTold"
    | "peerWonSilently"
    | "oursWon"
    | "mixed"
    | "split"
    | "bothLost"
    | "elementMissing"
    | "notACrossing";

function winnerBy(
    name: string | null,
    names: SameElementNames,
    same: (name: string, other: string) => boolean,
): NameWinner {
    if (name === null) return "missing";
    if (same(name, names.ours)) return "ours";
    if (same(name, names.peers)) return "peers";
    return same(name, names.before) ? "before" : "mixed";
}

export function winnerOf(name: string | null, names: SameElementNames): NameWinner {
    return winnerBy(name, names, (one, other) => one === other);
}

export function drawnWinnerOf(label: string | null, names: SameElementNames): NameWinner {
    return winnerBy(label, names, sameLabel);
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

/** Which side's name reached the document first; `null` when neither did. */
export function firstLandedOf(documentNames: readonly NameWinner[]): "ours" | "peers" | null {
    return (
        documentNames.find(
            (name): name is "ours" | "peers" => name === "ours" || name === "peers",
        ) ?? null
    );
}

const noCrossing = (path: NoCrossingPath): Crossing => ({ order: "none", path, dropReason: null });

const crossed = (
    order: CrossedOrder,
    path: CrossedPath,
    dropReason: DropReason | null = null,
): Crossing => ({ order, path, dropReason });

/** Ours first without a refusal, by what the aim was: a held throttle that let ours through is the peer's late write. */
const OURS_FIRST_PATH: Record<SameElementAim, CrossedPath> = {
    throttleHeld: "peerLate",
    roomCrossing: "roomCrossing",
    vsCodeBand: "bandWithoutRefusal",
};

/**
 * Which change landed first and by which path. A drop of ours means the
 * peer's change was there first; otherwise the name that reached the
 * document first tells it, unless the peer wrote on a room that held ours.
 */
export function crossingOf(evidence: CrossingEvidence): Crossing {
    if (evidence.aimMissed !== null) return noCrossing("aimMissed");
    if (!evidence.made) return noCrossing("notMade");
    const { drop, documentNames } = evidence;
    const oursReached = oursReachedDocument(documentNames);
    if (drop?.source === "host") {
        return crossed(
            "peerFirst",
            evidence.ourWriteRefused ? "vsCodeRefusedOurs" : "hostMergeRefused",
            drop.reason,
        );
    }
    const peerDrawnFirst = !evidence.editorOpenAtEnter || evidence.peerShownBeforeEnter === true;
    if (drop?.source === "page" && !oursReached && peerDrawnFirst) {
        return crossed("peerFirst", "pageLabelLoss");
    }
    if (evidence.peerSawOurs) return noCrossing("sequentialOursThenPeer");
    const first = firstLandedOf(documentNames);
    if (first === "ours") {
        return evidence.designIqRefusals > 0
            ? crossed("oursFirst", "designIqRefused")
            : crossed("oursFirst", OURS_FIRST_PATH[evidence.aim]);
    }
    if (first === "peers")
        return crossed("peerFirst", oursReached ? "oursOverPeer" : "lostUnexplained");
    return noCrossing("neitherLanded");
}

/** What the views agreeing on one name other than the peer's means. */
const AGREED_VERDICT: Record<Exclude<RoomWinner, "peers">, SameElementVerdict> = {
    ours: "oursWon",
    mixed: "mixed",
    before: "bothLost",
    missing: "elementMissing",
    // A canvas cannot read as unreadable, so the views never agree on it.
    unreadable: "split",
};

/** Criterion 3 holds for a crossing only when the peer wins in every view and a notice names the element. */
export function sameElementVerdict(
    { order }: Crossing,
    { room, document, canvas }: SameElementWinners,
    notice: NoticeNaming | null,
): SameElementVerdict {
    if (order === "none") return "notACrossing";
    if (room !== document || document !== canvas) return "split";
    if (room === "peers") return notice?.namesElement ? "peerWonAndTold" : "peerWonSilently";
    return AGREED_VERDICT[room];
}
