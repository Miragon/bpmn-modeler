import { Component, h } from "@bpmn-io/properties-panel/preact";

type EntryProps = Record<string, unknown>;

type EntryComponent = (props: EntryProps) => unknown;

type InertEntryComponent = new (props: EntryProps) => Component<EntryProps>;

interface InertableEntry {
    component?: unknown;
    [key: string]: unknown;
}

export interface InertableGroup {
    entries?: InertableEntry[];
    items?: { entries?: InertableEntry[]; [key: string]: unknown }[];
    [key: string]: unknown;
}

// One wrapper per component, so a re-render keeps the entry mounted.
const inertWrappers = new WeakMap<EntryComponent, InertEntryComponent>();
const wrappers = new WeakSet<object>();

function makeRootInert(root: Element | Text | undefined | null): void {
    if (root instanceof Element) {
        root.setAttribute("inert", "");
    }
}

// Marks the entry's own root rather than wrapping it: a wrapper would make every
// entry its parent's last child, which upstream's `:last-child` and `+` rules space.
function inertComponent(component: EntryComponent): unknown {
    if (wrappers.has(component)) {
        return component;
    }
    let wrapper = inertWrappers.get(component);
    if (!wrapper) {
        wrapper = class InertEntry extends Component<EntryProps> {
            override componentDidMount(): void {
                makeRootInert(this.base);
            }

            override componentDidUpdate(): void {
                makeRootInert(this.base);
            }

            override render(props: EntryProps) {
                return h(component as never, props);
            }
        };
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
 * Makes every entry inert and leaves the group and list item headers outside
 * it, so a group still opens and closes. For entries that ignore `disabled`;
 * mutates the groups in place and returns them.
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
