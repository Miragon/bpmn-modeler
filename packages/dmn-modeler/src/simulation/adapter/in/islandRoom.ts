import type { Disposer } from "@miragon/bpmn-modeler-types";

export interface IslandRoom {
    /** The custom property that carries the size, in px. */
    property: string;
    dimension: "width" | "height";
    /** Where the property is set, for the rules that leave room for the island. */
    on: HTMLElement;
}

/** Keeps `room.property` on `room.on` at the island's width or height as the island changes size. */
export function followIslandSize(island: HTMLElement, room: IslandRoom): Disposer {
    if (typeof ResizeObserver === "undefined") {
        return () => undefined;
    }
    const observer = new ResizeObserver(() => {
        const size = island.getBoundingClientRect()[room.dimension];
        room.on.style.setProperty(room.property, `${size}px`);
    });
    observer.observe(island);
    return () => {
        observer.disconnect();
        room.on.style.removeProperty(room.property);
    };
}
