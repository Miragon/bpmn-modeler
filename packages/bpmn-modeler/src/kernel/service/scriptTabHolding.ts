import { OPEN_SCRIPT_EDITORS_STORE, type ScriptIdentity } from "@miragon/bpmn-modeler-types/domain";

import {
    HOLDS_NOTHING,
    type HeldElements,
    holdsHeldPropertiesOf,
} from "../domain/heldInputAcrossPatch";
import type { CapturedInput, ImportCarryParticipant } from "./importCarry";
import type { LiveServices } from "./surfaceCore";

interface OpenScriptEditors {
    all(): readonly ScriptIdentity[];
}

const NOTHING: CapturedInput = {};

/**
 * The scripts open in a tab, which write what their elements hold from outside
 * the page. A patch that changes what such an element holds takes the full
 * import, whose report the tab judges against the keystrokes it sent; an import
 * clears nothing in the tab, so there is nothing to carry.
 */
export class ScriptTabHolding implements ImportCarryParticipant {
    constructor(private readonly services: LiveServices) {}

    heldElements(): HeldElements {
        const open = this.services.liveService<OpenScriptEditors>(OPEN_SCRIPT_EDITORS_STORE)?.all();
        return open?.length
            ? holdsHeldPropertiesOf(open.map((script) => script.elementId))
            : HOLDS_NOTHING;
    }

    capture(): CapturedInput {
        return NOTHING;
    }
}
