export interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface Sides<T> {
    readonly base: T;
    readonly ours: T;
    readonly theirs: T;
}

interface Delta {
    readonly x: number;
    readonly y: number;
}


// bpmn-js re-measures a label around its centre on whole pixels.
const MEASURE_TOLERANCE_PX = 1;

const sameBox = (a: Box, b: Box): boolean =>
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

const isZero = (delta: Delta) => delta.x === 0 && delta.y === 0;
const sameDelta = (a: Delta, b: Delta) => a.x === b.x && a.y === b.y;

/** How far `after` lies from `before` where it only moved, else `undefined`. */
function translation(before: Box, after: Box): Delta | undefined {
    if (before.width !== after.width || before.height !== after.height) return undefined;
    return { x: after.x - before.x, y: after.y - before.y };
}

/** How far a label's centre and top moved beyond its owner's move, a re-measure's rounding as none. */
function ownShift(before: Box, after: Box, ownerMove: Delta): Delta {
    const beyond = (moved: number) => (Math.abs(moved) <= MEASURE_TOLERANCE_PX ? 0 : moved);
    return {
        x: beyond(after.x + after.width / 2 - (before.x + before.width / 2) - ownerMove.x),
        y: beyond(after.y - before.y - ownerMove.y),
    };
}

/** The one move of two, or `undefined` where both moved differently. */
function oneOf(ours: Delta, theirs: Delta): Delta | undefined {
    if (isZero(ours) || sameDelta(ours, theirs)) return theirs;
    return isZero(theirs) ? ours : undefined;
}

/**
 * An external label's bounds both sides changed, merged relative to its owner
 * shape, as bpmn-js lays a label (`TextRenderer`: a re-measure keeps its
 * centre and top). Each side's change splits into a move of the owner, which
 * the label follows, a move of the label on its own, and a size, which only a
 * rename of the element sets: the merged label has the renamed side's size, or
 * the peer's where neither renamed (both are a measure of the old name), its
 * owner's move and its own move. Two different moves of the owner, two of the
 * label, two renames or a resize of the owner are refused (`undefined`): the
 * same property.
 */
export function mergedLabelBounds(
    owner: Sides<Box>,
    label: Sides<Box>,
    renamed: { readonly ours: boolean; readonly theirs: boolean },
): Box | undefined {
    if (sameBox(label.ours, label.base) || sameBox(label.ours, label.theirs)) return label.theirs;
    if (sameBox(label.theirs, label.base)) return label.ours;
    if (renamed.ours && renamed.theirs) return undefined;
    const ownerMoves = [owner.ours, owner.theirs].map((side) => translation(owner.base, side));
    const [ourOwnerMove, theirOwnerMove] = ownerMoves;
    if (!ourOwnerMove || !theirOwnerMove) return undefined;
    const ourShift = ownShift(label.base, label.ours, ourOwnerMove);
    const theirShift = ownShift(label.base, label.theirs, theirOwnerMove);
    const ownerMove = oneOf(ourOwnerMove, theirOwnerMove);
    const shift = oneOf(ourShift, theirShift);
    if (!ownerMove || !shift) return undefined;
    const [sized, sizedOwnerMove, sizedShift] = renamed.ours
        ? [label.ours, ourOwnerMove, ourShift]
        : [label.theirs, theirOwnerMove, theirShift];
    return {
        ...sized,
        x: sized.x + ownerMove.x - sizedOwnerMove.x + shift.x - sizedShift.x,
        y: sized.y + ownerMove.y - sizedOwnerMove.y + shift.y - sizedShift.y,
    };
}

