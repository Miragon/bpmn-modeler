import { missingEngineModdle, missingEngineModdleWarning } from "../domain/engineModdle";
import type { SurfaceBaseKind } from "../domain/surfaceBase";
import type { SurfaceReporter } from "./reporting";
import type { SurfaceServices } from "./surfaceCore";

interface ModdlePackages {
    getPackages(): readonly { readonly uri: string }[];
}

/** Warns once per engine, for the surface's lifetime, when a loaded model's engine has no moddle package. */
export class MissingEngineModdleReport {
    private readonly reportedEngines = new Set<string>();

    constructor(
        private readonly services: Pick<SurfaceServices, "optionalService">,
        private readonly reporter: SurfaceReporter,
        private readonly enabled: boolean,
    ) {}

    check(xml: string, kind: SurfaceBaseKind | undefined): void {
        // A viewer needs no engine package to show or keep a model's engine properties.
        if (!this.enabled || kind !== "modeler") {
            return;
        }
        const packages =
            this.services.optionalService<ModdlePackages>("moddle")?.getPackages() ?? [];
        const engine = missingEngineModdle(
            xml,
            packages.map(({ uri }) => uri),
        );
        if (engine && !this.reportedEngines.has(engine)) {
            this.reportedEngines.add(engine);
            this.reporter.warn(missingEngineModdleWarning(engine));
        }
    }
}
