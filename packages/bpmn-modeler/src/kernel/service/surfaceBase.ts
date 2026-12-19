import type BaseViewer from "bpmn-js/lib/BaseViewer";
import type { ImportXMLResult } from "bpmn-js/lib/BaseViewer";

import { baseOfLoaded, isBaseConstructor } from "../domain/surfaceBase";

/** What the kernel uses of the bpmn-js instance a base builds. */
export type KernelInstance = Pick<
    BaseViewer,
    "get" | "destroy" | "importXML" | "saveXML" | "saveSVG" | "getDefinitions"
> & {
    createDiagram?(): Promise<ImportXMLResult>;
};

export type BaseConstructor = new (options: object) => KernelInstance;

/** @param base A bpmn-js constructor or a lazy loader of one. */
export async function loadSurfaceBase(base: unknown): Promise<BaseConstructor> {
    const constructor = isBaseConstructor(base)
        ? base
        : baseOfLoaded(await (base as () => Promise<unknown>)());
    if (!isBaseConstructor(constructor)) {
        throw new TypeError("the base is neither a bpmn-js constructor nor a loader of one");
    }
    return constructor as BaseConstructor;
}
