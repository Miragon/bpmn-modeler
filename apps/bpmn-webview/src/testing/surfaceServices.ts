import type EventBus from "diagram-js/lib/core/EventBus";

/** The DI container of one bpmn-js surface. */
export interface SurfaceInjector {
    get<T>(name: string): T;
}

/**
 * Follows the webview's live surface through a bpmn-js module the bootstrap
 * hands every surface it builds; a mode switch replaces the surface, and a
 * destroyed one is forgotten.
 */
export class SurfaceServices {
    private readonly liveInjectors: SurfaceInjector[] = [];

    readonly module = {
        __init__: ["surfaceServicesProbe"],
        surfaceServicesProbe: ["type", this.probe()],
    };

    /** The injector of the surface built last and not yet destroyed. */
    current(): SurfaceInjector {
        const injector = this.liveInjectors.at(-1);
        if (!injector) throw new Error("The webview has no live surface");
        return injector;
    }

    /** The injectors of every surface not yet destroyed. */
    live(): SurfaceInjector[] {
        return [...this.liveInjectors];
    }

    get<T>(name: string): T {
        return this.current().get<T>(name);
    }

    private probe() {
        const liveInjectors = this.liveInjectors;
        class SurfaceServicesProbe {
            static $inject = ["injector", "eventBus"];

            constructor(injector: SurfaceInjector, eventBus: EventBus) {
                liveInjectors.push(injector);
                eventBus.on("diagram.destroy", () => {
                    liveInjectors.splice(liveInjectors.indexOf(injector), 1);
                });
            }
        }
        return SurfaceServicesProbe;
    }
}
