import {
    groupIndexesToToggle,
    hasGroupsOrScrollToRestore,
    openGroupIndexes,
} from "../../domain/propertiesPanelUiState";
import type { PanelStateStore } from "../../port/panelStateStore";

const PANEL_SCROLL_CONTAINER = ".bio-properties-panel-scroll-container";
const PANEL_GROUP = ".bio-properties-panel-group";
const PANEL_GROUP_HEADER = ".bio-properties-panel-group-header";
const PANEL_GROUP_OPEN_CLASS = "open";
const SCROLL_DEBOUNCE_MS = 100;

function groupHeader(group: HTMLElement): HTMLElement | null {
    return group.querySelector<HTMLElement>(PANEL_GROUP_HEADER);
}

/**
 * `@bpmn-io/properties-panel` sets `open` on the header only, and the group
 * body differs between regular and list groups, so the header is the one
 * element that reliably tracks expansion.
 */
function isGroupOpen(group: HTMLElement): boolean {
    return groupHeader(group)?.classList.contains(PANEL_GROUP_OPEN_CLASS) ?? false;
}

/**
 * Binds the `PropertiesPanelUiState` to a rendered `@bpmn-io/properties-panel`.
 * Lookups stay inside `panelRoot` so a second modeler's panel on the same page
 * is never mistaken for this one's.
 */
export class PropertiesPanelUiStateAdapter {
    constructor(
        private readonly store: PanelStateStore,
        private readonly panelRoot: HTMLElement,
        private readonly scheduleFrame: (callback: () => void) => void = (callback) =>
            requestAnimationFrame(callback),
    ) {}

    /**
     * Must run once the panel is rendered. Scroll waits one more frame so Preact
     * has committed the expanded groups; earlier it would clamp to the shorter
     * scroll height.
     */
    restoreGroupsAndScroll(): void {
        const saved = this.store.read();
        if (!hasGroupsOrScrollToRestore(saved)) {
            return;
        }
        this.scheduleFrame(() => {
            const container = this.scrollContainer();
            if (!container) {
                return;
            }
            const groups = this.groupsIn(container);
            const togglesNeeded = groupIndexesToToggle(
                groups.map(isGroupOpen),
                saved.expandedGroupIndexes,
            );
            for (const index of togglesNeeded) {
                groupHeader(groups[index])?.click();
            }
            const savedScroll = saved.panelScroll;
            if (savedScroll != null) {
                this.scheduleFrame(() => {
                    container.scrollTop = savedScroll;
                });
            }
        });
    }

    startPersisting(): void {
        const container = this.scrollContainer();
        if (!container) {
            return;
        }
        this.persistScrollDebounced(container);
        this.persistGroupExpansion(container);
    }

    private scrollContainer(): HTMLElement | null {
        return this.panelRoot.querySelector<HTMLElement>(PANEL_SCROLL_CONTAINER);
    }

    private groupsIn(container: HTMLElement): HTMLElement[] {
        return Array.from(container.querySelectorAll<HTMLElement>(PANEL_GROUP));
    }

    /** Every wheel pixel emits a scroll event, and each persist is a synchronous host storage write. */
    private persistScrollDebounced(container: HTMLElement): void {
        let timer: ReturnType<typeof setTimeout> | undefined;
        container.addEventListener("scroll", () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                this.store.merge({ panelScroll: container.scrollTop });
            }, SCROLL_DEBOUNCE_MS);
        });
    }

    /**
     * The panel exposes no expand/collapse event, so header class mutations are
     * the signal; other class changes in the subtree (focus, hover) are ignored.
     */
    private persistGroupExpansion(container: HTMLElement): void {
        const observer = new MutationObserver((mutations) => {
            const headerToggled = mutations.some(
                (mutation) =>
                    mutation.target instanceof HTMLElement &&
                    mutation.target.matches(PANEL_GROUP_HEADER),
            );
            if (!headerToggled) {
                return;
            }
            this.store.merge({
                expandedGroupIndexes: openGroupIndexes(this.groupsIn(container).map(isGroupOpen)),
            });
        });
        observer.observe(container, {
            subtree: true,
            attributes: true,
            attributeFilter: ["class"],
        });
    }
}
