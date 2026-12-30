import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { OWN_POINTER, OWN_SELECTION, PEER_PRESENCE } from "../../domain/peerPresenceName";
import { OwnPointer } from "../../service/OwnPointer";
import { OwnSelection } from "../../service/OwnSelection";
import { PeerPresence } from "../../service/PeerPresence";

const PeerPresenceModule = {
    // The pointer's service has to see whether the first import succeeds.
    __init__: [PEER_PRESENCE, OWN_POINTER],
    [PEER_PRESENCE]: ["type", PeerPresence],
    [OWN_SELECTION]: ["type", OwnSelection],
    [OWN_POINTER]: ["type", OwnPointer],
};

/**
 * @experimental Outlines what others select or edit and draws their pointers, in each one's colour
 * and with their name, and reports what the surface's own user selects and points at.
 */
export function peerPresence(): BpmnFeature {
    return { id: "peerPresence", modules: [PeerPresenceModule] };
}
