// The same element's words, one per member of each union, for the summary
// and the criteria: a new member fails to compile until it has its text.

import type { NoticeNamer } from "./noticeNaming";
import type {
    CrossedOrder,
    CrossedPath,
    CrossingPath,
    NoCrossingPath,
    RoomWinner,
    SameElementAim,
    SameElementVerdict,
} from "./sameElement";

export type CrossingVerdict = Exclude<SameElementVerdict, "notACrossing">;

const keysOf = <Key extends string>(record: Record<Key, string>) => Object.keys(record) as Key[];

export const AIM_TEXT: Record<SameElementAim, string> = {
    throttleHeld: "throttle held",
    roomCrossing: "room crossing",
    vsCodeBand: "VS Code band",
};

export const ORDER_TEXT: Record<CrossedOrder, string> = {
    peerFirst: "peer first",
    oursFirst: "ours first",
};
export const CROSSED_ORDERS = keysOf(ORDER_TEXT);

const CROSSED_PATH_TEXT: Record<CrossedPath, string> = {
    hostMergeRefused: "host merge refused",
    vsCodeRefusedOurs: "VS Code refused ours",
    pageLabelLoss: "page label loss",
    designIqRefused: "designIQ refused",
    roomCrossing: "room crossing",
    bandWithoutRefusal: "band without a refusal",
    peerLate: "the peer's rename came after ours",
    oursOverPeer: "ours over peer",
    lostUnexplained: "ours lost unexplained",
};

const NO_CROSSING_TEXT: Record<NoCrossingPath, string> = {
    aimMissed: "aim missed",
    notMade: "not made",
    sequentialOursThenPeer: "the peer saw our name",
    neitherLanded: "neither name reached the document",
};
export const NO_CROSSING_PATHS = keysOf(NO_CROSSING_TEXT);

export const PATH_TEXT: Record<CrossingPath, string> = {
    ...CROSSED_PATH_TEXT,
    ...NO_CROSSING_TEXT,
};

export const VERDICT_TEXT: Record<CrossingVerdict, string> = {
    peerWonAndTold: "peer won and told",
    peerWonSilently: "peer won silently",
    oursWon: "ours won",
    mixed: "mixed",
    split: "split",
    bothLost: "both lost",
    elementMissing: "element gone",
};
export const CROSSING_VERDICTS = keysOf(VERDICT_TEXT);

export const WINNER_TEXT: Record<RoomWinner, string> = {
    peers: "peer",
    ours: "ours",
    mixed: "mixed",
    before: "before",
    missing: "missing",
    unreadable: "unreadable",
};
export const ROOM_WINNERS = keysOf(WINNER_TEXT);

export const NAMED_BY_TEXT: Record<NoticeNamer, string> = {
    nameBefore: "its name before",
    peersName: "the peer's name",
    id: "its id",
};
