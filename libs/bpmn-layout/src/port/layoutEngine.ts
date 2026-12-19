import type { LayoutResult } from "../domain/geometry";

/**
 * The seam between "compute a layout" and "apply it".
 *
 * The port speaks pure geometry rather than XML so a future in-memory
 * implementation need not reproduce an XML round trip, and so swapping the
 * engine leaves the applier, the commands and the hosts untouched.
 */
export interface LayoutEngine {
    /**
     * @param xml The current diagram, serialized.
     * @returns Absolute geometry for every element the engine laid out.
     * @throws LayoutEngineError when the engine could not produce a layout.
     */
    computeLayout(xml: string): Promise<LayoutResult>;
}
