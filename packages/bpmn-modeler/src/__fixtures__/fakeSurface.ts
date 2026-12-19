import { vi } from "vitest";
import { NoModelerError } from "@miragon/bpmn-modeler-types";

/**
 * A surface for a preset facade's spec: `getService` answers from `services`
 * and throws once the surface is destroyed; `members` adds the surface methods
 * a spec calls.
 */
export function fakeSurface<Surface>(services: Record<string, unknown> = {}, members: object = {}) {
    let destroyed = false;
    const listeners = new Map<string, (event: unknown) => void>();
    const eventBus = {
        on: (event: string, listener: (event: unknown) => void) => listeners.set(event, listener),
        off: (event: string) => listeners.delete(event),
    };
    const injector = { get: (name: string) => services[name] ?? null };
    const surface = {
        ...members,
        getService: (name: string) => {
            if (destroyed) {
                throw new NoModelerError();
            }
            return name === "eventBus" ? eventBus : name === "injector" ? injector : services[name];
        },
        destroy: vi.fn(() => {
            destroyed = true;
        }),
    };
    return { surface: surface as unknown as Surface, listeners, destroy: surface.destroy };
}
