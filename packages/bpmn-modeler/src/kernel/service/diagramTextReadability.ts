import { isBlankDocument } from "@miragon/bpmn-modeler-types/domain";

interface ModdleSurface {
    getService<T>(name: string): T;
}

interface ParsingModdle {
    fromXML(xml: string, type: string): Promise<unknown>;
}

const ignoreUncheckedStructure = (): void => undefined;

/**
 * @internal Whether `surface` would import `text`, asked without touching its
 * canvas. A blank text, and a surface that cannot be asked (destroyed meanwhile),
 * count as readable, so the caller goes on as it did before the guard.
 */
export async function isReadableBy(
    surface: ModdleSurface,
    text: string | undefined,
): Promise<boolean> {
    if (isBlankDocument(text)) {
        return true;
    }
    try {
        // Loaded on demand: the page's first chunk imports this file statically.
        const { KernelDiagramTextGuard } = await import("./diagramTextGuard");
        const guard = new KernelDiagramTextGuard(
            surface.getService<ParsingModdle>("moddle"),
            ignoreUncheckedStructure,
        );
        return (await guard.inspect(text ?? "")).kind === "accepted";
    } catch {
        return true;
    }
}
