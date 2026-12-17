import type { ThreeSides } from "./threeSides";

export interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** Which side renamed the element, the one edit whose label size wins. */
export interface Renamed {
    readonly ours: boolean;
    readonly theirs: boolean;
}

// bpmn-js re-measures a label around its centre and rounds to whole pixels.
const MEASURE_TOLERANCE_PX = 1;

const sameBox = (a: Box, b: Box): boolean =>
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

const sameSize = (a: Box, b: Box): boolean => a.width === b.width && a.height === b.height;

const near = (a: number, b: number): boolean => Math.abs(a - b) <= MEASURE_TOLERANCE_PX;

const centreX = (box: Box): number => box.x + box.width / 2;

const offsetBelow = (owner: Box, label: Box): number => label.y - (owner.y + owner.height);

/** Below its owner and centred on it: where bpmn-js lays an external label and keeps it through a move. */
const inDefaultPlace = (owner: Box, label: Box): boolean =>
    offsetBelow(owner, label) >= 0 && near(centreX(label), centreX(owner));

type Side = "ours" | "theirs";

/** The side whose label size bpmn-js measured last, or `undefined` where two measures clash. */
function sizedSide(label: ThreeSides<Box>, renamed: Renamed): Side | undefined {
    if (renamed.ours !== renamed.theirs) return renamed.ours ? "ours" : "theirs";
    if (renamed.ours) return undefined;
    const [ourMeasure, theirMeasure] = [
        !sameSize(label.ours, label.base),
        !sameSize(label.theirs, label.base),
    ];
    if (ourMeasure && theirMeasure && !sameSize(label.ours, label.theirs)) return undefined;
    return ourMeasure && !theirMeasure ? "ours" : "theirs";
}

/** The owner's bounds after both edits: the one side's move, or `undefined` for two different ones. */
function mergedOwner(owner: ThreeSides<Box>): Box | undefined {
    if (sameBox(owner.ours, owner.base) || sameBox(owner.ours, owner.theirs)) return owner.theirs;
    return sameBox(owner.theirs, owner.base) ? owner.ours : undefined;
}

/**
 * An external label's bounds both sides changed, as one bpmn-js lays it after
 * both edits, or `undefined` where this cannot reproduce bpmn-js. Only a label
 * in bpmn-js's default place on all three sides is merged: below its owner,
 * centred, at one offset (±1 px, a re-measure's rounding). bpmn-js moves such
 * a label with its owner and re-measures it around its centre, keeping its top,
 * so the merged label is the side that measured it last (a rename, else the
 * one side whose size differs from the base) moved with the owner to the
 * merged owner. Refused: a label placed elsewhere (bpmn-js's adaptive place,
 * or moved by hand), a resized owner, two different moves of the owner, two
 * renames and two different re-measures.
 */
export function mergedLabelBounds(
    owner: ThreeSides<Box>,
    label: ThreeSides<Box>,
    renamed: Renamed,
): Box | undefined {
    if (sameBox(label.ours, label.base) || sameBox(label.ours, label.theirs)) return label.theirs;
    if (sameBox(label.theirs, label.base)) return label.ours;
    const sides = [owner.base, owner.ours, owner.theirs];
    const labels = [label.base, label.ours, label.theirs];
    if (!sides.every((side) => sameSize(side, owner.base))) return undefined;
    if (!sides.every((side, index) => inDefaultPlace(side, labels[index]))) return undefined;
    const offsets = sides.map((side, index) => offsetBelow(side, labels[index]));
    if (!offsets.every((offset) => near(offset, offsets[0]))) return undefined;
    const sized = sizedSide(label, renamed);
    const merged = mergedOwner(owner);
    if (!sized || !merged) return undefined;
    return {
        ...label[sized],
        x: label[sized].x + merged.x - owner[sized].x,
        y: label[sized].y + merged.y - owner[sized].y,
    };
}
