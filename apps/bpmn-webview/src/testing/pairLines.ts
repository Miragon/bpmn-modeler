/**
 * The pairs' lines for merging one element by property, read
 * from what VS Code writes for each pair: D, two kinds of edit of one
 * element, kept where the write holds both, apart those whose labels lie
 * elsewhere than bpmn-js lays them; S, one property both changed, where the
 * peer wins with a notice; and the pairs of different elements.
 */

/** One pair as VS Code merges it: the merge and the host's gate. */
export interface PairRow {
    readonly localKind: string;
    readonly peerKind: string;
    readonly relation: "same" | "adjacent" | "apart";
    /** `task` for an activity, else `event`, `gateway` or `flow`. */
    readonly elementClass: string;
    /** The host wrote the merge, or the document already held both edits. */
    readonly written: boolean;
    /** `propertyOutcomes`' losses, of the written text or, refused, of the peer's. */
    readonly lost: readonly string[];
    readonly clash: readonly { readonly winner: string }[];
    /** A written label off the play or far. */
    readonly labelsOff: boolean;
    readonly misplaced: boolean;
    readonly derived: boolean;
}

export interface KeptLine {
    pairs: number;
    kept: number;
    /** Kept pairs with a label off the play or far. */
    labelsOff: number;
}

export interface PeerWinsLine {
    pairs: number;
    refused: number;
    peerWins: number;
    localWins: number;
    mixed: number;
}

export interface DifferentElementsLine {
    pairs: number;
    written: number;
    refused: number;
    misplaced: number;
    derived: number;
    /** Written pairs that lost or mixed a property. */
    lost: number;
    labelsOff: number;
}

export interface PairLinesSummary {
    readonly dTasks: KeptLine;
    readonly dOthers: KeptLine;
    readonly s: PeerWinsLine;
    /** Two renames of one flow, apart from S as E2 reported them. */
    readonly sFlowLabel: PeerWinsLine;
    readonly different: DifferentElementsLine;
}

const D_KINDS = [
    ["rename", "documentation"],
    ["rename", "attribute"],
    ["rename", "move"],
    ["labelMove", "move"],
    ["label", "waypoint"],
    ["extension", "rename"],
    ["extensionItem", "rename"],
];
const S_KINDS = new Set(["rename", "move", "documentation", "attribute", "labelMove", "waypoint"]);

export function pairLines(rows: readonly PairRow[]): PairLinesSummary {
    const summary: PairLinesSummary = {
        dTasks: { pairs: 0, kept: 0, labelsOff: 0 },
        dOthers: { pairs: 0, kept: 0, labelsOff: 0 },
        s: emptyPeerWins(),
        sFlowLabel: emptyPeerWins(),
        different: {
            pairs: 0,
            written: 0,
            refused: 0,
            misplaced: 0,
            derived: 0,
            lost: 0,
            labelsOff: 0,
        },
    };
    for (const row of rows) {
        const lostAny = row.lost.length > 0 || row.clash.length > 0;
        if (row.relation !== "same") {
            const line = summary.different;
            line.pairs++;
            if (!row.written) {
                line.refused++;
                continue;
            }
            line.written++;
            if (row.misplaced) line.misplaced++;
            if (row.derived) line.derived++;
            if (lostAny) line.lost++;
            if (row.labelsOff) line.labelsOff++;
            continue;
        }
        if (isD(row.localKind, row.peerKind)) {
            const line = row.elementClass === "task" ? summary.dTasks : summary.dOthers;
            line.pairs++;
            if (!row.written || lostAny) continue;
            line.kept++;
            if (row.labelsOff) line.labelsOff++;
            continue;
        }
        if (row.localKind !== row.peerKind) continue;
        const line = S_KINDS.has(row.localKind)
            ? summary.s
            : row.localKind === "label"
              ? summary.sFlowLabel
              : undefined;
        if (!line) continue;
        const winners = new Set(row.clash.map((entry) => entry.winner));
        line.pairs++;
        if (!row.written) line.refused++;
        if (!row.written && row.lost.length === 0 && winners.size === 1 && winners.has("peer")) {
            line.peerWins++;
        }
        if (winners.has("local")) line.localWins++;
        if (winners.has("neither")) line.mixed++;
    }
    return summary;
}

function isD(local: string, peer: string): boolean {
    return (
        local !== peer &&
        D_KINDS.some(([a, b]) => (local === a && peer === b) || (local === b && peer === a))
    );
}

function emptyPeerWins(): PeerWinsLine {
    return { pairs: 0, refused: 0, peerWins: 0, localWins: 0, mixed: 0 };
}
