import { EditorSelectionChangedCommand } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import { SelectionShare } from "./selectionShare";

class SelectingSurface {
    private listener: ((elementIds: string[]) => void) | undefined;

    onSelection(listener: (elementIds: string[]) => void): () => void {
        this.listener = listener;
        return () => (this.listener = undefined);
    }

    select(...elementIds: string[]): void {
        this.listener?.(elementIds);
    }
}

function shareWithHost() {
    const posted: EditorSelectionChangedCommand[] = [];
    const share = new SelectionShare({ postMessage: (command) => posted.push(command) });
    return { share, selections: () => posted.map(({ selection }) => selection) };
}

describe("SelectionShare", () => {
    it("tells the host each selection, and an empty one after it", () => {
        const { share, selections } = shareWithHost();
        const surface = new SelectingSurface();
        share.shareOf(surface);

        surface.select("Task_1", "Flow_1");
        surface.select();

        expect(selections()).toEqual([["Task_1", "Flow_1"], []]);
    });

    it("says nothing of an editor that opens with nothing selected", () => {
        const { share, selections } = shareWithHost();
        const surface = new SelectingSurface();
        share.shareOf(surface);

        surface.select();

        expect(selections()).toEqual([]);
    });

    it("says nothing when a mode switch carries the selection over", () => {
        const { share, selections } = shareWithHost();
        const [before, after] = [new SelectingSurface(), new SelectingSurface()];
        share.shareOf(before);
        before.select("Task_1");

        share.shareOf(after);
        after.select("Task_1");

        expect(selections()).toEqual([["Task_1"]]);
    });

    it("no longer listens to a surface another replaced", () => {
        const { share, selections } = shareWithHost();
        const [before, after] = [new SelectingSurface(), new SelectingSurface()];
        share.shareOf(before);
        share.shareOf(after);

        before.select("Task_1");

        expect(selections()).toEqual([]);
    });

    it("takes the selection back when the next surface reports none", () => {
        const { share, selections } = shareWithHost();
        const surface = new SelectingSurface();
        share.shareOf(surface);
        surface.select("Task_1");

        share.shareOf(undefined);

        expect(selections()).toEqual([["Task_1"], []]);
    });
});
