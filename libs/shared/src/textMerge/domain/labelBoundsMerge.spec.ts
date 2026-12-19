import { describe, expect, it } from "vitest";

import { mergedLabelBounds, type Renamed } from "./labelBoundsMerge";
import type { RouteBox as Box } from "./routeRelay";
import type { ThreeSides } from "./threeSides";

const box = (x: number, y: number, width: number, height: number): Box => ({
    x,
    y,
    width,
    height,
});
const moved = (b: Box, dx: number, dy: number) => box(b.x + dx, b.y + dy, b.width, b.height);
const sides = <T>(base: T, ours: T, theirs: T): ThreeSides<T> => ({ base, ours, theirs });

const NOT_RENAMED: Renamed = { ours: false, theirs: false };
const OURS_RENAMED: Renamed = { ours: true, theirs: false };
const THEIRS_RENAMED: Renamed = { ours: false, theirs: true };

const EVENT = box(152, 102, 36, 36);
// bpmn-js's default place: below its owner, centred.
const LABEL = box(146, 145, 48, 14);
// A rename re-measures around the centre and keeps the top.
const RENAMED = box(140, 145, 60, 14);

// Bounds one bpmn-js wrote when it played both edits of a crossing.
const END_1 = box(692, 162, 36, 36);
const END_1_LABEL = box(687, 205, 47, 14);
const END_1_REMEASURED = box(689, 205, 44, 14);
const START_1 = box(182, 162, 36, 36);
const START_1_LABEL = box(179, 205, 43, 14);
const START_1_REMEASURED = box(181, 205, 40, 14);
const END_2 = box(1152, 422, 36, 36);
const END_2_LABEL = box(1157, 465, 26, 14);

describe("mergedLabelBounds", () => {
    it.each<[string, ThreeSides<Box>, ThreeSides<Box>, Renamed, Box]>([
        [
            "moves our renamed label by the peer's move of its owner",
            sides(EVENT, EVENT, moved(EVENT, 40, 80)),
            sides(LABEL, RENAMED, moved(LABEL, 40, 80)),
            OURS_RENAMED,
            moved(RENAMED, 40, 80),
        ],
        [
            "moves the peer's renamed label by our move of its owner",
            sides(EVENT, moved(EVENT, -30, 80), EVENT),
            sides(LABEL, moved(LABEL, -30, 80), RENAMED),
            THEIRS_RENAMED,
            moved(RENAMED, -30, 80),
        ],
        [
            "keeps our rename's size against the peer's re-measure of the old name",
            sides(EVENT, EVENT, EVENT),
            sides(LABEL, RENAMED, box(146, 145, 49, 14)),
            OURS_RENAMED,
            RENAMED,
        ],
        [
            // bpmn-js wrote 589 here; centring the label on its owner gives 588.
            "takes the size of the side bpmn-js re-measured, at the place the other side moved it",
            sides(END_1, END_1, box(592, 276, 36, 36)),
            sides(END_1_LABEL, END_1_REMEASURED, box(587, 319, 47, 14)),
            NOT_RENAMED,
            box(589, 319, 44, 14),
        ],
        [
            "takes the re-measured size of a documented event the peer moved down",
            sides(START_1, START_1, moved(START_1, 0, 52)),
            sides(START_1_LABEL, START_1_REMEASURED, moved(START_1_LABEL, 0, 52)),
            NOT_RENAMED,
            box(181, 257, 40, 14),
        ],
        [
            "takes the re-measured size of the peer where our side moved the event",
            sides(END_1, moved(END_1, 76, -39), END_1),
            sides(END_1_LABEL, moved(END_1_LABEL, 76, -39), END_1_REMEASURED),
            NOT_RENAMED,
            box(765, 166, 44, 14),
        ],
        [
            "takes a label that touches its owner as in its default place",
            sides(EVENT, EVENT, moved(EVENT, 40, 80)),
            sides(box(146, 138, 48, 14), box(140, 138, 60, 14), box(186, 218, 48, 14)),
            OURS_RENAMED,
            box(180, 218, 60, 14),
        ],
        [
            "moves the label by its owner's whole-pixel move, as bpmn-js adds it",
            sides(box(152.6, 102, 36, 36), box(152.6, 102, 36, 36), box(192.6, 102, 36, 36)),
            sides(box(146, 145, 48, 14), box(140, 145, 60, 14), box(186, 145, 48, 14)),
            OURS_RENAMED,
            box(180, 145, 60, 14),
        ],
        [
            "takes a re-measure within a pixel as no move",
            sides(EVENT, EVENT, moved(EVENT, 0, 80)),
            sides(LABEL, box(147, 145, 47, 14), moved(LABEL, 0, 80)),
            NOT_RENAMED,
            box(147, 225, 47, 14),
        ],
    ])("%s", (_name, owner, label, renamed, expected) => {
        expect(mergedLabelBounds(owner, label, renamed)).toEqual(expected);
    });

    it.each<[string, ThreeSides<Box>, ThreeSides<Box>, Renamed]>([
        [
            // bpmn-js put the moved side's label above the event, two lines high.
            "refuses a label bpmn-js placed above its moved event",
            sides(END_2, box(1062, 312, 36, 36), END_2),
            sides(END_2_LABEL, box(1067, 274.5, 26, 27), box(1157, 465, 27, 14)),
            NOT_RENAMED,
        ],
        [
            "refuses a rename against a label bpmn-js placed above the moved event",
            sides(END_2, box(1045, 342, 36, 36), END_2),
            sides(END_2_LABEL, box(1050, 304.5, 26, 27), box(1149, 465, 43, 14)),
            THEIRS_RENAMED,
        ],
        [
            "refuses a label above its owner on every side",
            sides(box(425, 155, 50, 50), box(425, 155, 50, 50), box(425, 184, 50, 50)),
            sides(box(434, 125, 32, 14), box(435, 125, 30, 14), box(434, 154, 32, 14)),
            NOT_RENAMED,
        ],
        [
            "refuses a label moved by hand against a move of its owner",
            sides(EVENT, EVENT, moved(EVENT, 0, 80)),
            sides(LABEL, moved(LABEL, 20, 10), moved(LABEL, 0, 80)),
            NOT_RENAMED,
        ],
        [
            "refuses a label moved by hand against a rename",
            sides(EVENT, EVENT, EVENT),
            sides(LABEL, RENAMED, moved(LABEL, -17, 29)),
            OURS_RENAMED,
        ],
        [
            "refuses a label moved sideways by hand against a move of its owner",
            sides(EVENT, EVENT, moved(EVENT, 0, 80)),
            sides(LABEL, moved(LABEL, 30, 0), moved(LABEL, 0, 80)),
            NOT_RENAMED,
        ],
        [
            "refuses a label moved straight down by hand against a move of its owner",
            sides(EVENT, EVENT, moved(EVENT, 0, 80)),
            sides(LABEL, moved(LABEL, 0, 20), moved(LABEL, 0, 80)),
            NOT_RENAMED,
        ],
        [
            "refuses a label beside its owner",
            sides(EVENT, EVENT, moved(EVENT, 0, 80)),
            sides(box(200, 110, 48, 14), box(200, 110, 49, 14), box(200, 190, 48, 14)),
            NOT_RENAMED,
        ],
        [
            "refuses a resize of the owner",
            sides(EVENT, box(152, 102, 50, 50), EVENT),
            sides(LABEL, box(153, 159, 48, 14), RENAMED),
            THEIRS_RENAMED,
        ],
        [
            "refuses two renames",
            sides(EVENT, EVENT, moved(EVENT, 0, 80)),
            sides(LABEL, RENAMED, box(130, 225, 80, 27)),
            { ours: true, theirs: true },
        ],
        [
            "refuses two renames measured to one size",
            sides(EVENT, EVENT, moved(EVENT, 0, 80)),
            sides(LABEL, RENAMED, moved(RENAMED, 0, 80)),
            { ours: true, theirs: true },
        ],
        [
            "refuses two different re-measures without a rename",
            sides(END_2, END_2, moved(END_2, -38, 66)),
            sides(END_2_LABEL, box(1157, 465, 27, 14), box(1119, 531, 26, 27)),
            NOT_RENAMED,
        ],
        [
            "refuses a move of the owner off whole pixels, which no bpmn-js drag makes",
            sides(EVENT, EVENT, moved(EVENT, 0.5, 80)),
            sides(LABEL, RENAMED, moved(LABEL, 0.5, 80)),
            OURS_RENAMED,
        ],
        [
            "refuses a move of the owner down off whole pixels",
            sides(EVENT, EVENT, moved(EVENT, 0, 80.5)),
            sides(LABEL, RENAMED, moved(LABEL, 0, 80.5)),
            OURS_RENAMED,
        ],
        [
            "refuses two different moves of the owner",
            sides(EVENT, moved(EVENT, 0, 80), moved(EVENT, 0, -80)),
            sides(LABEL, moved(LABEL, 0, 80), moved(LABEL, 0, -80)),
            NOT_RENAMED,
        ],
    ])("%s", (_name, owner, label, renamed) => {
        expect(mergedLabelBounds(owner, label, renamed)).toBeUndefined();
    });

    it.each<[string, ThreeSides<Box>, Box]>([
        ["takes our label where the peer left it", sides(LABEL, RENAMED, LABEL), RENAMED],
        ["takes the peer's label where our side left it", sides(LABEL, LABEL, RENAMED), RENAMED],
        ["takes a label both changed alike", sides(LABEL, RENAMED, RENAMED), RENAMED],
        [
            "takes our label moved down by hand where the peer left it",
            sides(LABEL, moved(LABEL, 0, 20), LABEL),
            moved(LABEL, 0, 20),
        ],
        [
            "takes our label grown a line where the peer left it",
            sides(LABEL, box(146, 145, 48, 27), LABEL),
            box(146, 145, 48, 27),
        ],
        [
            "takes the peer's label moved by hand where our side left it",
            sides(LABEL, LABEL, moved(LABEL, 30, -60)),
            moved(LABEL, 30, -60),
        ],
        [
            "takes a label both moved alike by hand",
            sides(LABEL, moved(LABEL, 30, -60), moved(LABEL, 30, -60)),
            moved(LABEL, 30, -60),
        ],
    ])("%s", (_name, label, expected) => {
        expect(mergedLabelBounds(sides(EVENT, EVENT, EVENT), label, NOT_RENAMED)).toEqual(expected);
    });
});
