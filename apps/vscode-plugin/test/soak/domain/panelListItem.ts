// panel-list-item-typing: criterion 6 for a field inside a properties panel
// list item, whose open state the panel loses when it mounts anew.

/** Well inside the panel's 600 ms debounce: the typed value still waits in the field. */
export const LIST_ITEM_PEER_WRITE_DELAY_MS = 100;

/** A field inside a collapsible list item of a list group, by the ids the panel renders. */
export interface PanelListItemField {
    /** The list item's `data-entry-id`. */
    readonly listItemId: string;
    /** The field's DOM id. */
    readonly fieldId: string;
}

/** The name field of the element's first C7 input parameter. */
export function inputParameterNameField(elementId: string): PanelListItemField {
    const listItemId = `${elementId}-inputParameter-0`;
    return { listItemId, fieldId: `bio-properties-panel-${listItemId}-name` };
}

/** What the field should hold after each key run; no spaces, as a variable name. */
export interface ListItemValues {
    readonly first: string;
    readonly laterKeys: string;
    readonly later: string;
    readonly afterBackspace: string;
}

export function expectedListItemValues(tryIndex: number): ListItemValues {
    const first = `carrier${tryIndex}`;
    // Uppercase and a digit: lowercase letters are canvas shortcuts if the keys reach the canvas.
    const laterKeys = "Z1";
    const later = first + laterKeys;
    return { first, laterKeys, later, afterBackspace: later.slice(0, -1) };
}

/** Where the page's focus is: the canvas takes a Backspace as delete, the body drops it. */
type ListItemFocus = "field" | "panel" | "canvas" | "body" | "elsewhere";

/** The field as the page shows it at one moment; `listItemOpen` is false when the item is not shown at all. */
export interface ListItemFieldState {
    readonly listItemOpen: boolean;
    readonly focus: ListItemFocus;
    readonly fieldValue: string | null;
}

/** One try: two key runs, each followed by a peer's change of another element, then Backspace. */
export interface ListItemTypingRecord {
    readonly values: ListItemValues;
    /** The field held the first keys before the peer's change. */
    readonly made: boolean;
    /** The parameter's name in the room once the first keys had time to commit. */
    readonly firstKeysInRoom: string | null;
    readonly afterPeer: ListItemFieldState;
    readonly laterKeysInRoom: string | null;
    readonly afterSecondPeer: ListItemFieldState;
    readonly afterBackspace: { readonly taskInRoom: boolean; readonly valueInRoom: string | null };
}

function fieldFindings(state: ListItemFieldState, change: string): string[] {
    return [
        ...(state.listItemOpen ? [] : [`list item: collapsed after ${change}`]),
        ...(state.focus === "field"
            ? []
            : [`list item: the field lost the focus to the ${state.focus} after ${change}`]),
    ];
}

/** A try whose keys never reached the field says nothing about what a peer's change does to it. */
export function listItemTypingFindings(record: ListItemTypingRecord): string[] {
    if (!record.made) return [];
    const { values, afterBackspace } = record;
    return [
        ...(record.firstKeysInRoom === values.first
            ? []
            : ["list item: the first keys did not reach the room as typed"]),
        ...fieldFindings(record.afterPeer, "the peer's change"),
        ...(record.laterKeysInRoom === values.later
            ? []
            : ["list item: the later keys did not reach the room as typed"]),
        ...fieldFindings(record.afterSecondPeer, "the second peer's change"),
        ...(!afterBackspace.taskInRoom
            ? ["list item: Backspace deleted the task"]
            : afterBackspace.valueInRoom === values.afterBackspace
              ? []
              : ["list item: Backspace did not reach the field"]),
    ];
}
