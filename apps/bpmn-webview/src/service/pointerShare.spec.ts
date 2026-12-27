import type { EditorPointerMovedCommand } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import { PointerShare } from "./pointerShare";

type Pointer = EditorPointerMovedCommand["pointer"];

class PointingSurface {
    private readonly listeners = new Set<(pointer: Pointer) => void>();

    onPointer(listener: (pointer: Pointer) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    point(pointer: Pointer): void {
        this.listeners.forEach((listener) => listener(pointer));
    }

    get followed(): number {
        return this.listeners.size;
    }
}

function shareWithHost() {
    const posted: EditorPointerMovedCommand[] = [];
    const share = new PointerShare({ postMessage: (command) => posted.push(command) });
    return { share, pointers: () => posted.map(({ pointer }) => pointer) };
}

const HERE = { x: 10, y: 20 };

describe("PointerShare", () => {
    it("follows no pointer until someone can see it", () => {
        const { share, pointers } = shareWithHost();
        const surface = new PointingSurface();
        share.shareOf(surface);
        expect(surface.followed).toBe(0);

        share.follow(true);
        share.follow(true);
        expect(surface.followed).toBe(1);
        surface.point(HERE);
        surface.point(null);

        expect(pointers()).toEqual([HERE, null]);
    });

    it("takes the pointer back once nobody looks any more", () => {
        const { share, pointers } = shareWithHost();
        const surface = new PointingSurface();
        share.shareOf(surface);
        share.follow(true);
        surface.point(HERE);

        share.follow(false);

        expect(surface.followed).toBe(0);
        expect(pointers()).toEqual([HERE, null]);
    });

    it("follows the surface a mode switch builds next, and the one before no longer", () => {
        const { share, pointers } = shareWithHost();
        const [before, after] = [new PointingSurface(), new PointingSurface()];
        share.shareOf(before);
        share.follow(true);
        before.point(HERE);

        share.shareOf(after);
        expect(before.followed).toBe(0);
        expect(pointers()).toEqual([HERE, null]);
        after.point({ x: 1, y: 1 });

        expect(pointers()).toEqual([HERE, null, { x: 1, y: 1 }]);
    });

    it("takes the pointer back when the next surface reports none", () => {
        const { share, pointers } = shareWithHost();
        const surface = new PointingSurface();
        share.shareOf(surface);
        share.follow(true);
        surface.point(HERE);

        share.shareOf(undefined);

        expect(pointers()).toEqual([HERE, null]);
    });

    it("says nothing of a pointer that was never there", () => {
        const { share, pointers } = shareWithHost();
        share.shareOf(new PointingSurface());
        share.follow(true);
        share.follow(false);
        share.shareOf(undefined);

        expect(pointers()).toEqual([]);
    });
});
