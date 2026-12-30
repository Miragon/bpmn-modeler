import type { ScenarioName } from "../../domain/scenarioCatalog";
import type { Scenario } from "../Scenario";
import { DragAcrossPeer } from "./dragAcrossPeer";
import { LabelTyping } from "./labelTyping";
import { PanelListItemTyping } from "./panelListItemTyping";
import { PanelTyping } from "./panelTyping";
import { PeerEmpties } from "./peerEmpties";
import { RaceBand } from "./raceBand";
import { SameElementOursFirst } from "./sameElementOursFirst";
import { SameElementPeerFirst } from "./sameElementPeerFirst";
import { Save } from "./save";
import { UndoAfterPeer } from "./undoAfterPeer";
import { WideEdit } from "./wideEdit";

/** A new scenario per run, so an aim (race band, panel) starts over with each state. */
export function scenarioNamed(name: ScenarioName): Scenario {
    switch (name) {
        case "race-band":
            return new RaceBand();
        case "drag-across-peer":
            return new DragAcrossPeer();
        case "label-typing":
            return new LabelTyping();
        case "panel-typing":
            return new PanelTyping();
        case "panel-list-item-typing":
            return new PanelListItemTyping();
        case "peer-empties":
            return new PeerEmpties();
        case "undo-after-peer":
            return new UndoAfterPeer();
        case "save":
            return new Save();
        case "same-element-peer-first":
            return new SameElementPeerFirst();
        case "same-element-ours-first":
            return new SameElementOursFirst();
        case "wide-edit":
            return new WideEdit();
    }
}
