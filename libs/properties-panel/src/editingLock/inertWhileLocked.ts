import { Component, h } from "@bpmn-io/properties-panel/preact";

type PanelProps = Record<string, unknown>;

type PanelComponent = (props: PanelProps) => unknown;

type InertComponent = new (props: PanelProps) => Component<PanelProps>;

interface InertableEntry {
    component?: unknown;
    [key: string]: unknown;
}

export interface InertableGroup {
    component?: unknown;
    entries?: InertableEntry[];
    items?: { entries?: InertableEntry[]; [key: string]: unknown }[];
    [key: string]: unknown;
}

const HEADER_ACTIONS =
    ":scope > .bio-properties-panel-group-header > .bio-properties-panel-group-header-buttons > " +
    ":not(.bio-properties-panel-arrow, .bio-properties-panel-dot)";

const wrappers = new WeakSet<object>();

// Marks the drawn root rather than wrapping it in a box: a box would make every
// entry its parent's last child, which upstream's `:last-child` and `+` rules space.
function inertWrapperFactory(markInert: (root: Element) => void) {
    // One wrapper per component, so a re-render keeps it mounted.
    const cache = new WeakMap<PanelComponent, InertComponent>();
    return (component: PanelComponent): unknown => {
        if (wrappers.has(component)) {
            return component;
        }
        let wrapper = cache.get(component);
        if (!wrapper) {
            wrapper = class InertWhileLocked extends Component<PanelProps> {
                override componentDidMount(): void {
                    if (this.base instanceof Element) markInert(this.base);
                }

                override componentDidUpdate(): void {
                    if (this.base instanceof Element) markInert(this.base);
                }

                override render(props: PanelProps) {
                    return h(component as never, props);
                }
            };
            cache.set(component, wrapper);
            wrappers.add(wrapper);
        }
        return wrapper;
    };
}

const inertEntry = inertWrapperFactory((root) => root.setAttribute("inert", ""));

const inertHeaderActions = inertWrapperFactory((root) => {
    for (const action of root.querySelectorAll(HEADER_ACTIONS)) {
        action.setAttribute("inert", "");
    }
});

function makeInert(entries: InertableEntry[] | undefined): void {
    for (const entry of entries ?? []) {
        if (typeof entry?.component === "function") {
            entry.component = inertEntry(entry.component as PanelComponent);
        }
    }
}

/** Makes every entry inert; for entries that ignore `disabled`. Mutates the groups in place. */
export function makeEntriesInert<G extends InertableGroup>(groups: G[]): G[] {
    for (const group of groups) {
        makeInert(group?.entries);
        for (const item of group?.items ?? []) {
            makeInert(item?.entries);
        }
    }
    return groups;
}

/**
 * Makes every group header action inert but the section toggle, so a group
 * still opens and closes; no header action reads `disabled`. Mutates the
 * groups in place.
 */
export function makeHeaderActionsInert<G extends InertableGroup>(groups: G[]): G[] {
    for (const group of groups) {
        if (typeof group?.component === "function") {
            group.component = inertHeaderActions(group.component as PanelComponent);
        }
    }
    return groups;
}
