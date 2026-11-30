import type { EditingSurface } from "../../kernel/port/bpmnSurface";
import type { SurfaceServices } from "../../kernel/service/surfaceCore";

interface OptionalLookup {
    get<T>(name: string, strict: false): T | null;
}

/** A built surface's services, with the optional lookup the preset facades' handles need. */
export function surfaceServicesOf(surface: Pick<EditingSurface, "getService">): SurfaceServices {
    return {
        service: (name) => surface.getService(name),
        optionalService: (name) =>
            surface.getService<OptionalLookup>("injector").get(name, false) ?? undefined,
    };
}
