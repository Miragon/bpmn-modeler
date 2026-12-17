/**
 * The acceptance oracle for a merged crossing edit: the text one bpmn-js
 * writes after making both edits, where a label or a route lies as one person
 * would see it after both (#3037, owner decisions 2026-12-16/17).
 */

export interface PlayingModeler {
    importXML(xml: string): Promise<unknown>;
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
}

/**
 * The peer's edit first, as it reached the document first; a bend point
 * before a move of the flow's end, which would otherwise bend the re-laid route.
 */
export function playOrder<T extends { readonly kind: string }>(local: T, peer: T): readonly [T, T] {
    return local.kind === "waypoint" && peer.kind === "move" ? [local, peer] : [peer, local];
}

/**
 * Imports `start`, makes each edit in turn and exports; `undefined` where an
 * edit throws, as one does for an element the start no longer holds.
 */
export async function bothEditsPlayed(
    modeler: PlayingModeler,
    start: string,
    edits: ReadonlyArray<() => void>,
): Promise<string | undefined> {
    try {
        await modeler.importXML(start);
        for (const edit of edits) edit();
        return (await modeler.saveXML({ format: true })).xml;
    } catch {
        return undefined;
    }
}
