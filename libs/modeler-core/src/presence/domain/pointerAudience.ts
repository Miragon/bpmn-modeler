import type { Peer } from "@miragon/bpmn-modeler-types/domain";

/** Whether someone in the room can see where the user points: an agent looks at no canvas. */
export function hasPointerAudience(peers: readonly Peer[]): boolean {
    return peers.some(({ user }) => user.kind === "human");
}
