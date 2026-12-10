import { h } from "@bpmn-io/properties-panel/preact";

type EntryComponent = (props: Record<string, unknown>) => unknown;

interface InertableEntry {
    component?: unknown;
    [key: string]: unknown;
}

export interface InertableGroup {
    entries?: InertableEntry[];
    items?: { entries?: InertableEntry[]; [key: string]: unknown }[];
    [key: string]: unknown;
}

export const LOCKED_ENTRY_CLASS = "bio-properties-panel-locked-entry";

// One wrapper per component, so a re-render keeps the entry mounted.
const inertWrappers = new WeakMap<EntryComponent, EntryComponent>();
const wrappers = new WeakSet<EntryComponent>();

function inertComponent(component: EntryComponent): EntryComponent {
    if (wrappers.has(component)) {
        return component;
    }
    let wrapper = inertWrappers.get(component);
    if (!wrapper) {
        wrapper = (props) =>
            h("div", { class: LOCKED_ENTRY_CLASS, inert: true }, h(component as never, props));
        inertWrappers.set(component, wrapper);
        wrappers.add(wrapper);
    }
    return wrapper;
}

function makeInert(entries: InertableEntry[] | undefined): void {
    for (const entry of entries ?? []) {
        if (typeof entry?.component === "function") {
            entry.component = inertComponent(entry.component as EntryComponent);
        }
    }
}

/**
 * Draws every entry inside an inert box and leaves the group and list item
 * headers outside it, so a group still opens and closes. For entries that ignore
 * `disabled`; mutates the groups in place and returns them.
 */
export function makeEntriesInert<G extends InertableGroup>(groups: G[]): G[] {
    for (const group of groups) {
        makeInert(group?.entries);
        for (const item of group?.items ?? []) {
            makeInert(item?.entries);
        }
    }
    return groups;
}
