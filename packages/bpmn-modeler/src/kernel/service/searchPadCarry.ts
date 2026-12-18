import { HOLDS_NOTHING, HOLDS_UNKNOWN, type HeldElements } from "../domain/heldInputAcrossPatch";
import type { LocalInputLoss } from "../domain/localInputLoss";
import { searchAcrossImport } from "../domain/searchAcrossImport";
import type { CapturedInput, ImportCarryParticipant } from "./importCarry";
import type { LiveServices } from "./surfaceCore";
import { type HeldSearchPad, SearchPadInternals } from "./upstreamInternals/searchPadInternals";

interface Identified {
    readonly id: string;
}

interface SearchPad {
    isOpen(): boolean;
}

interface Canvas {
    getRootElements(): readonly Identified[];
}

interface ElementRegistry {
    get(id: string): object | undefined;
    getAll(): readonly Identified[];
}

const NOTHING: CapturedInput = {};

/**
 * An open search pad when an import of an outside change clears the diagram:
 * diagram-js keeps it open with results and an Escape restore that point into
 * the cleared diagram. It stays open, since closing it hands the next typed key
 * to a canvas shortcut; its results and restore are emptied at the clear and
 * found again in the re-imported diagram.
 */
export class SearchPadCarry implements ImportCarryParticipant {
    // A rejected text clears nothing, so the pad has nothing stale to hold.
    readonly keptWhileLocked = true;

    constructor(private readonly services: LiveServices) {}

    // diagram-js closes the pad on any `elements.changed`, so a patch would close it.
    heldElements(): HeldElements {
        return this.openPad() ? HOLDS_UNKNOWN : HOLDS_NOTHING;
    }

    capture(): CapturedInput {
        const pad = this.openPad();
        if (!pad) {
            return NOTHING;
        }
        const held = pad.takeHeld();
        return { resume: () => this.resume(held) };
    }

    // Runs after the view restore, which would otherwise replace the preselected result.
    // A search moves only the view, so it follows the view's rule and refreshes after a
    // failed re-import too: the diagram it drew is what the view restore went back to.
    private resume(held: HeldSearchPad): readonly LocalInputLoss[] {
        const pad = this.openPad();
        const canvas = this.services.liveService<Canvas>("canvas");
        const registry = this.services.liveService<ElementRegistry>("elementRegistry");
        if (!pad || !canvas || !registry) {
            return [];
        }
        const after = searchAcrossImport(held, {
            resultIds: pad.search(held.query),
            rootIds: canvas.getRootElements().map((root) => root.id),
            elementIds: new Set(registry.getAll().map((element) => element.id)),
        });
        if (after.preselectId !== undefined) {
            pad.preselect(after.preselectId);
        }
        pad.restoreTo({
            root: after.rootId === undefined ? null : (registry.get(after.rootId) ?? null),
            selection: after.selectedIds.flatMap((id) => registry.get(id) ?? []),
            viewbox: after.restoresViewbox ? held.viewbox : null,
        });
        return [];
    }

    // A viewer registers no search pad; a closed one is not read, so a changed shape stays quiet.
    private openPad(): SearchPadInternals | undefined {
        const searchPad = this.services.liveService<SearchPad>("searchPad");
        return searchPad?.isOpen() ? new SearchPadInternals(searchPad) : undefined;
    }
}
