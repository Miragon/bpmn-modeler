import { describe, expect, it } from "vitest";

import { type Box, mergedLabelBounds, type Sides } from "./diGeometryMerge";

const box = (x: number, y: number, width: number, height: number): Box => ({
    x,
    y,
    width,
    height,
});
const OWNER = box(152, 102, 36, 36);
const LABEL = box(146, 145, 48, 14);
// A rename re-measures the label around its centre and keeps its top (TextRenderer).
const RENAMED = box(140, 145, 60, 14);
type Renamed = Omit<Sides<boolean>, "base">;
const NOT_RENAMED: Renamed = { ours: false, theirs: false };
const OURS_RENAMED: Renamed = { ours: true, theirs: false };
const THEIRS_RENAMED: Renamed = { ours: false, theirs: true };
const moved = (b: Box, dx: number, dy: number) => box(b.x + dx, b.y + dy, b.width, b.height);

describe("mergedLabelBounds", () => {
    it.each<[string, [Box, Box, Box], [Box, Box, Box], Box | undefined, Renamed?]>([
        [
            "moves our renamed label by the peer's move of its owner",
            [OWNER, OWNER, moved(OWNER, 40, 80)],
            [LABEL, RENAMED, moved(LABEL, 40, 80)],
            moved(RENAMED, 40, 80),
            OURS_RENAMED,
        ],
        [
            "moves the peer's renamed label by our move of its owner",
            [OWNER, moved(OWNER, -30, 80), OWNER],
            [LABEL, moved(LABEL, -30, 80), RENAMED],
            moved(RENAMED, -30, 80),
            THEIRS_RENAMED,
        ],
        [
            "keeps our label move relative to an owner the peer moved",
            [OWNER, OWNER, moved(OWNER, 30, -80)],
            [LABEL, moved(LABEL, 10, 0), moved(LABEL, 30, -80)],
            moved(LABEL, 40, -80),
        ],
        [
            "moves a renamed label by the other side's move of the label alone",
            [OWNER, OWNER, OWNER],
            [LABEL, RENAMED, moved(LABEL, 10, 20)],
            moved(RENAMED, 10, 20),
            OURS_RENAMED,
        ],
        [
            "takes the one side that changed the label",
            [OWNER, OWNER, OWNER],
            [LABEL, RENAMED, LABEL],
            RENAMED,
            OURS_RENAMED,
        ],
        [
            "refuses two moves of the owner",
            [OWNER, moved(OWNER, 0, 80), moved(OWNER, 0, -80)],
            [LABEL, moved(LABEL, 0, 80), moved(LABEL, 0, -80)],
            undefined,
        ],
        [
            "refuses two moves of the label alone",
            [OWNER, OWNER, OWNER],
            [LABEL, moved(LABEL, 10, 0), moved(LABEL, -10, 5)],
            undefined,
        ],
        [
            "refuses two renames",
            [OWNER, OWNER, OWNER],
            [LABEL, RENAMED, box(130, 145, 80, 27)],
            undefined,
            { ours: true, theirs: true },
        ],
        [
            "keeps a move of the owner and of its label on one side against a rename",
            [OWNER, moved(OWNER, 0, 80), OWNER],
            [LABEL, moved(LABEL, 10, 80), RENAMED],
            moved(RENAMED, 10, 80),
            THEIRS_RENAMED,
        ],
        [
            "keeps our rename's size against a re-measure of the old name by the peer",
            [OWNER, OWNER, OWNER],
            [LABEL, RENAMED, box(146, 145, 49, 14)],
            RENAMED,
            OURS_RENAMED,
        ],
        [
            "keeps our rename against a move whose label bpmn-js re-measured",
            [OWNER, OWNER, moved(OWNER, 0, 80)],
            [LABEL, RENAMED, box(146, 225, 48, 27)],
            moved(RENAMED, 0, 80),
            OURS_RENAMED,
        ],
        [
            "keeps the peer's size where neither side renamed",
            [OWNER, OWNER, moved(OWNER, 0, 80)],
            [LABEL, box(156, 145, 48, 27), box(146, 225, 49, 14)],
            box(156, 225, 49, 14),
        ],
        [
            "refuses a resize of the owner",
            [OWNER, box(152, 102, 50, 50), OWNER],
            [LABEL, box(160, 160, 48, 14), RENAMED],
            undefined,
        ],
    ])(
        "%s",
        (_name, [ownerBase, ownerOurs, ownerTheirs], [base, ours, theirs], expected, renamed) => {
            expect(
                mergedLabelBounds(
                    { base: ownerBase, ours: ownerOurs, theirs: ownerTheirs },
                    { base, ours, theirs },
                    renamed ?? NOT_RENAMED,
                ),
            ).toEqual(expected);
        },
    );
});
