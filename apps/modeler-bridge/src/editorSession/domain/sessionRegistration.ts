import { EDITOR_KINDS, EditorKind } from "../../protocol/domain/editorSessionProtocol";

/** What `session/register` does with the editor id it names. */
export type Registration = "open" | "reseed" | "replace";

/** A registered editor's session and kind, as the bridge holds it and a register names it. */
export interface SessionIdentity {
    readonly sessionId?: number;
    readonly kind: EditorKind;
}

/**
 * The editor a `session/register` asks for: a BPMN editor when it names none.
 * The wire carries any string, so a name that is no editor kind gives `undefined`.
 */
export function editorKindOf(requested: string | undefined): EditorKind | undefined {
    if (requested === undefined) return "bpmn";
    return EDITOR_KINDS.find((kind) => kind === requested);
}

/**
 * Only the same session of the same kind is re-seeded, as after a bridge
 * restart; anything else held under the id is replaced.
 */
export function registrationOf(
    held: SessionIdentity | undefined,
    requested: SessionIdentity,
): Registration {
    if (held === undefined) return "open";
    const sameSession =
        requested.sessionId !== undefined &&
        held.sessionId === requested.sessionId &&
        held.kind === requested.kind;
    return sameSession ? "reseed" : "replace";
}
