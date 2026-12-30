import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { OWN_SELECTION, PEER_PRESENCE } from "../../domain/peerPresenceName";
import { OwnSelection } from "../../service/OwnSelection";
import { PeerPresence } from "../../service/PeerPresence";

const PeerPresenceModule = {
    __init__: [PEER_PRESENCE],
    [PEER_PRESENCE]: ["type", PeerPresence],
    [OWN_SELECTION]: ["type", OwnSelection],
};

/**
 * @experimental Outlines what others select or edit, in each one's colour and with their name, and
 * reports what the surface's own user selects.
 */
export function peerPresence(): BpmnFeature {
    return { id: "peerPresence", modules: [PeerPresenceModule] };
}
