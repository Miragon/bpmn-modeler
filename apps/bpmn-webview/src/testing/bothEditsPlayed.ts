/**
 * The acceptance oracle for a merged crossing edit: the text one bpmn-js
 * writes after making both edits, where a label or a route lies as one person
 * would see it after both.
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

/** The played text, or why the play failed, so a run can tell a broken play from an edit the start cannot take. */
export type PlayResult = { readonly xml: string } | { readonly error: string };

/** Imports `start`, makes each edit in turn and exports. */
export async function bothEditsPlayed(
    modeler: PlayingModeler,
    start: string,
    edits: ReadonlyArray<() => void>,
): Promise<PlayResult> {
    try {
        await modeler.importXML(start);
        for (const edit of edits) edit();
        const { xml } = await modeler.saveXML({ format: true });
        return xml === undefined ? { error: "the export holds no text" } : { xml };
    } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
    }
}

/** The played text; `undefined` where the play failed. */
export function playedXml(result: PlayResult): string | undefined {
    return "xml" in result ? result.xml : undefined;
}
