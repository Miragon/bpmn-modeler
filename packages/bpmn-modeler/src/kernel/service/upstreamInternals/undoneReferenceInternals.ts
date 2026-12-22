/**
 * Typed adapter around a bpmn-js 18.33 behaviour that loses a reference on
 * redo: the revert of `connection.reconnect` in `BpmnUpdater` deletes the new
 * source's `default` whenever the moved flow was the old source's, so the redo
 * of a gateway's type change finds none to keep.
 */

interface Moddle {
    default?: unknown;
}

interface DrawnElement {
    readonly businessObject: Moddle;
}

/** The new source of a `connection.reconnect`. */
export const newSourceOf = (context: { readonly newSource?: DrawnElement }): Moddle | undefined =>
    context.newSource?.businessObject;
