import { afterEach, describe, expect, it, vi } from "vitest";

import { mountModeTabs, type ModeTabsOptions } from "./modeTabs";

const GERMAN: Record<string, string> = {
    Mode: "Modus",
    View: "Ansicht",
    Design: "Entwurf",
    Implement: "Umsetzung",
};

function mount(overrides: Partial<ModeTabsOptions> = {}) {
    const host = document.createElement("div");
    const tabsEl = document.createElement("div");
    const title = document.createElement("span");
    title.textContent = "Properties";
    tabsEl.append(title);
    host.append(tabsEl);
    document.body.append(host);
    const onSelect = vi.fn();
    const onEscape = vi.fn();
    const tabs = mountModeTabs({
        tabsEl,
        host,
        translate: (template) => template,
        onSelect,
        onEscape,
        ...overrides,
    });
    const tabList = () => tabsEl.querySelector<HTMLElement>("[role=tablist]");
    const tab = (mode: string) =>
        tabsEl.querySelector<HTMLButtonElement>(`[role=tab][data-mode="${mode}"]`)!;
    const all = () => [...tabsEl.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    return { tabs, host, tabsEl, title, onSelect, onEscape, tabList, tab, all };
}

const press = (target: Element, key: string, modifiers: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...modifiers,
    });
    target.dispatchEvent(event);
    return event;
};

afterEach(() => {
    document.body.replaceChildren();
});

describe("mountModeTabs", () => {
    it("replaces the element's content with one tab per mode, the current one selected", () => {
        const { tabs, tabsEl, title, tabList, all } = mount();

        tabs.render({ mode: "design", engine: "c7", busy: false });

        expect(tabsEl.contains(title)).toBe(false);
        expect(tabList()?.getAttribute("aria-label")).toBe("Mode");
        expect(all().map((tab) => tab.querySelector(".mode-tab-label")?.textContent)).toEqual([
            "View",
            "Design",
            "Implement",
        ]);
        expect(all().map((tab) => tab.getAttribute("aria-selected"))).toEqual([
            "false",
            "true",
            "false",
        ]);
        expect(all()[0].title).toBe("Read-only");
    });

    it("stamps the host with the mode and whether a switch is running", () => {
        const { tabs, host } = mount();

        tabs.render({ mode: "implement", engine: "c8", busy: true });

        expect(host.getAttribute("data-surface-mode")).toBe("implement");
        expect(host.getAttribute("aria-busy")).toBe("true");
    });

    it("selects another available mode on a click, and not the current one", () => {
        const { tabs, tab, onSelect } = mount();
        tabs.render({ mode: "design", engine: "c7", busy: false });

        tab("design").click();
        tab("view").click();

        expect(onSelect).toHaveBeenCalledExactlyOnceWith("view");
    });

    it("offers Implement without an engine as unavailable, with the reason", () => {
        const { tabs, tab, onSelect } = mount();
        tabs.render({ mode: "design", engine: undefined, busy: false });

        tab("implement").click();

        expect(tab("implement").getAttribute("aria-disabled")).toBe("true");
        expect(tab("implement").title).toBe(
            "Implement needs a Camunda execution platform — this model has none.",
        );
        expect(onSelect).not.toHaveBeenCalled();
    });

    it("keeps one tab stop on the selected tab and moves focus with the arrow keys", () => {
        const { tabs, tab, all } = mount();
        tabs.render({ mode: "view", engine: undefined, busy: false });
        tab("view").focus();

        expect(all().map((each) => each.tabIndex)).toEqual([0, -1, -1]);
        expect(press(tab("view"), "ArrowRight").defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(tab("design"));
        press(tab("design"), "ArrowRight");
        expect(document.activeElement).toBe(tab("implement"));
        press(tab("implement"), "ArrowRight");
        expect(document.activeElement).toBe(tab("view"));
        press(tab("view"), "ArrowLeft");
        expect(document.activeElement).toBe(tab("implement"));
        expect(press(tab("implement"), "Home").defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(tab("view"));
        press(tab("view"), "End");
        expect(document.activeElement).toBe(tab("implement"));
    });

    it("moves focus without selecting, so an arrow never starts a switch", () => {
        const { tabs, tab, onSelect } = mount();
        tabs.render({ mode: "view", engine: "c7", busy: false });

        press(tab("view"), "ArrowRight");

        expect(onSelect).not.toHaveBeenCalled();
        expect(tab("view").getAttribute("aria-selected")).toBe("true");
    });

    it.each([{ altKey: true }, { ctrlKey: true }, { metaKey: true }])(
        "leaves an arrow key with a modifier to the page (%o)",
        (modifiers) => {
            const { tabs, tab } = mount();
            tabs.render({ mode: "view", engine: "c7", busy: false });
            tab("view").focus();

            const event = press(tab("view"), "ArrowRight", modifiers);

            expect(event.defaultPrevented).toBe(false);
            expect(document.activeElement).toBe(tab("view"));
        },
    );

    it("gives the focus back to the selected tab once a switch that took it is done", () => {
        const { tabs, tab } = mount();
        tabs.render({ mode: "view", engine: "c7", busy: false });
        tab("design").focus();

        tab("design").click();
        tabs.render({ mode: "view", engine: "c7", busy: true });
        // The rebuild locks the page, which drops the focus.
        tab("design").blur();
        tabs.render({ mode: "design", engine: "c7", busy: false });

        expect(document.activeElement).toBe(tab("design"));
    });

    it("leaves the focus alone after a switch the tabs did not hold it for", () => {
        const { tabs } = mount();
        const outside = document.createElement("button");
        document.body.append(outside);
        tabs.render({ mode: "view", engine: "c7", busy: true });
        outside.focus();

        tabs.render({ mode: "view", engine: "c7", busy: false });

        expect(document.activeElement).toBe(outside);
    });

    it("never takes the focus back from where the user moved it during the switch", () => {
        const { tabs, tab } = mount();
        const elsewhere = document.createElement("button");
        document.body.append(elsewhere);
        tabs.render({ mode: "view", engine: "c7", busy: false });
        tab("design").focus();

        tab("design").click();
        tabs.render({ mode: "view", engine: "c7", busy: true });
        elsewhere.focus();
        tabs.render({ mode: "design", engine: "c7", busy: false });

        expect(document.activeElement).toBe(elsewhere);
    });

    it("can be destroyed twice", () => {
        const unsubscribe = vi.fn();
        const { tabs, tabsEl, title } = mount({ onLabelChange: () => unsubscribe });
        tabs.render({ mode: "view", engine: "c7", busy: false });

        tabs.destroy();
        tabs.destroy();

        expect([...tabsEl.children]).toEqual([title]);
        expect(unsubscribe).toHaveBeenCalledOnce();
    });

    it("hands Escape to the host", () => {
        const { tabs, tab, onEscape } = mount();
        tabs.render({ mode: "view", engine: "c7", busy: false });

        press(tab("view"), "Escape");

        expect(onEscape).toHaveBeenCalledOnce();
    });

    it("relabels the tabs and their width-keeping copy when the language changes", () => {
        let relabel = (): void => undefined;
        let language: Record<string, string> = {};
        const { tabs, tab, tabList } = mount({
            translate: (template) => language[template] ?? template,
            onLabelChange: (apply) => {
                relabel = apply;
            },
        });
        tabs.render({ mode: "view", engine: "c7", busy: false });

        language = GERMAN;
        relabel();

        expect(tab("design").querySelector(".mode-tab-label")?.textContent).toBe("Entwurf");
        expect(tab("design").querySelector("[aria-hidden=true]")?.textContent).toBe("Entwurf");
        expect(tabList()?.getAttribute("aria-label")).toBe("Modus");
    });

    it("renders idempotently", () => {
        const { tabs, all } = mount();

        tabs.render({ mode: "view", engine: "c7", busy: false });
        tabs.render({ mode: "implement", engine: "c7", busy: false });

        expect(all()).toHaveLength(3);
        expect(all().map((tab) => tab.getAttribute("aria-selected"))).toEqual([
            "false",
            "false",
            "true",
        ]);
    });

    it("offers no tabs for a single mode, keeps the element's content and still stamps the host", () => {
        const { tabs, tabsEl, title, host, tabList } = mount({ modes: ["implement"] });

        tabs.render({ mode: "implement", engine: "c8", busy: false });

        expect(tabList()).toBeNull();
        expect([...tabsEl.children]).toEqual([title]);
        expect(host.getAttribute("data-surface-mode")).toBe("implement");
    });

    it("restores the element's content and stops relabelling once destroyed", () => {
        const unsubscribe = vi.fn();
        const { tabs, tabsEl, title } = mount({ onLabelChange: () => unsubscribe });
        tabs.render({ mode: "view", engine: "c7", busy: false });

        tabs.destroy();

        expect([...tabsEl.children]).toEqual([title]);
        expect(unsubscribe).toHaveBeenCalledOnce();
    });
});
