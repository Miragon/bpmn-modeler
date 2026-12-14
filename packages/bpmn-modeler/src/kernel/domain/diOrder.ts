/** A plane's DI elements as the canvas holds them when an export starts. */
export interface PlaneAtExport<Di> {
    /** The DI elements the export writes, in canvas order: what stock bpmn-js writes. */
    readonly canvasOrder: readonly Di[];
    /** The DI elements this one must come after: its canvas container's and its host's. */
    readonly mustFollow: (di: Di) => readonly Di[];
    /** The DI that this one replaced in a type change, whose place it takes. */
    readonly replaced: (di: Di) => Di | undefined;
}

export interface DiOrderOnExport<Di> {
    /** The order to keep for the next export: the given one with this export's new DI placed in it. */
    readonly remembered: readonly Di[];
    /** The order the export writes. */
    readonly written: readonly Di[];
}

export function diOrderOnExport<Di>(
    remembered: readonly Di[],
    plane: PlaneAtExport<Di>,
): DiOrderOnExport<Di> {
    return { remembered, written: plane.canvasOrder };
}
