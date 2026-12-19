import { SearchPadAcrossImport, type SearchPadDiagram } from "@miragon/bpmn-modeler-browser";

import { HOLDS_NOTHING, HOLDS_UNKNOWN, type HeldElements } from "../domain/heldInputAcrossPatch";
import type { LocalInputLoss } from "../domain/localInputLoss";
import type { CapturedInput, ImportCarryParticipant } from "./importCarry";
import type { LiveServices } from "./surfaceCore";

type SearchPad = NonNullable<SearchPadDiagram["searchPad"]>;

const NOTHING: CapturedInput = {};

/** Carries an open search pad across an import, as {@link SearchPadAcrossImport} describes. */
export class SearchPadCarry implements ImportCarryParticipant {
    // A rejected text clears nothing, so the pad has nothing stale to hold.
    readonly keptWhileLocked = true;

    constructor(private readonly services: LiveServices) {}

    // diagram-js closes the pad on any `elements.changed`, so a patch would close it.
    heldElements(): HeldElements {
        return this.searchPad()?.isOpen() ? HOLDS_UNKNOWN : HOLDS_NOTHING;
    }

    capture(): CapturedInput {
        const held = SearchPadAcrossImport.holdOpen(this.searchPad());
        return held ? { resume: () => this.resume(held) } : NOTHING;
    }

    // Runs after the view restore, which would otherwise replace the preselected result.
    // A search moves only the view, so it follows the view's rule and refreshes after a
    // failed re-import too: the diagram it drew is what the view restore went back to.
    private resume(held: SearchPadAcrossImport): readonly LocalInputLoss[] {
        held.refreshOn({
            searchPad: this.searchPad(),
            canvas: this.services.liveService("canvas"),
            elementRegistry: this.services.liveService("elementRegistry"),
        });
        return [];
    }

    // A viewer registers no search pad.
    private searchPad(): SearchPad | undefined {
        return this.services.liveService<SearchPad>("searchPad");
    }
}
