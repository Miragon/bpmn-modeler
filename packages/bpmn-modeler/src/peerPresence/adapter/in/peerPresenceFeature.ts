import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { PEER_PRESENCE } from "../../domain/peerPresenceName";
import { PeerPresence } from "../../service/PeerPresence";

const PeerPresenceModule = {
    __init__: [PEER_PRESENCE],
    [PEER_PRESENCE]: ["type", PeerPresence],
};

/** @experimental Outlines what others select or edit, in each one's colour and with their name. */
export function peerPresence(): BpmnFeature {
    return { id: "peerPresence", modules: [PeerPresenceModule] };
}
