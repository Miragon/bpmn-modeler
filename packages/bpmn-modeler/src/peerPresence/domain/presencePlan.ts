import type { Peer, PeerUser, PolylinePoint } from "@miragon/bpmn-modeler-types/domain";

import type { Bounds } from "../../kernel/domain/peerChange";

interface PlannedOutline {
    readonly elementId: string;
    /** How many peers' outlines lie inside this one. */
    readonly rank: number;
    /** The highest rank on the element. */
    readonly outermost: number;
}

interface OutlinedPeer {
    readonly clientId: number;
    readonly user: PeerUser;
    readonly outlines: readonly PlannedOutline[];
}

interface PresencePlan {
    readonly outlined: readonly OutlinedPeer[];
    /** The peers without an outline in the shown view, who are named beside it instead. */
    readonly listed: readonly PeerUser[];
}

export function presencePlan(
    peers: readonly Peer[],
    isShown: (elementId: string) => boolean,
): PresencePlan {
    const marks = peers.map(({ clientId, user, canvas }) => ({
        clientId,
        user,
        elementIds: [...new Set(canvas?.selection)].filter(isShown),
    }));
    const peersOn = new Map<string, number>();
    const ranked = marks.map(({ clientId, user, elementIds }) => ({
        clientId,
        user,
        outlines: elementIds.map((elementId) => {
            const rank = peersOn.get(elementId) ?? 0;
            peersOn.set(elementId, rank + 1);
            return { elementId, rank };
        }),
    }));
    return {
        outlined: ranked
            .filter(({ outlines }) => outlines.length > 0)
            .map(({ clientId, user, outlines }) => ({
                clientId,
                user,
                outlines: outlines.map((outline) => ({
                    ...outline,
                    outermost: peersOn.get(outline.elementId)! - 1,
                })),
            })),
        listed: ranked.filter(({ outlines }) => outlines.length === 0).map(({ user }) => user),
    };
}

function topmost(contour: readonly PolylinePoint[]): PolylinePoint | undefined {
    return [...contour].sort((a, b) => a.y - b.y || a.x - b.x)[0];
}

export function isInside({ x, y }: PolylinePoint, view: Bounds): boolean {
    return x >= view.x && x <= view.x + view.width && y >= view.y && y <= view.y + view.height;
}

interface NamedOutline {
    /** The element's outermost outline, as the names of all its peers stand above every line. */
    readonly contour: readonly PolylinePoint[];
    readonly rank: number;
}

interface NameAnchor extends PolylinePoint {
    /** How many names stand below this one. */
    readonly rank: number;
}

/** Where a peer's one name stands: on its first outline whose name the view shows, else on its first. */
export function nameAnchor(
    outlines: readonly NamedOutline[],
    view: Bounds,
): NameAnchor | undefined {
    const anchors = outlines.flatMap(({ contour, rank }) => {
        const top = topmost(contour);
        return top ? [{ x: top.x, y: top.y, rank }] : [];
    });
    return anchors.find((anchor) => isInside(anchor, view)) ?? anchors[0];
}
