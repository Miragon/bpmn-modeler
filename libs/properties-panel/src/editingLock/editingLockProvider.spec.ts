import { act } from "@bpmn-io/properties-panel/preact/test-utils";
import { EDITING_LOCK_CHANGED } from "@miragon/bpmn-modeler-types/domain";
import { describe, expect, it, vi } from "vitest";

import { BPMN_NAMESPACES, renderPanel } from "../__fixtures__/panelHarness";
import { EditingLockProvider, PANEL_ENTRIES_IGNORE_DISABLED } from "./EditingLockProvider";

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN_NAMESPACES} id="Definitions_1">
  <bpmn:process id="Process_1" name="Orders">
    <bpmn:task id="Task_1" name="Check order" />
  </bpmn:process>
</bpmn:definitions>`;

async function lockablePanel({ locked = false, entriesIgnoreDisabled = false } = {}) {
    const lock = { locked, isLocked: () => lock.locked };
    const selected: unknown[] = [];
    const panel = await renderPanel(XML, "Process_1", {
        editingLock: lock,
        extraServices: {
            selection: { get: () => selected },
            ...(entriesIgnoreDisabled ? { [PANEL_ENTRIES_IGNORE_DISABLED]: true } : {}),
        },
    });
    await act(() => {
        new EditingLockProvider(panel.renderer, panel.eventBus, panel.injector);
        panel.eventBus.fire("propertiesPanel.providersChanged");
    });
    const fields = () => [
        ...panel.host.querySelectorAll<HTMLInputElement>(
            ".bio-properties-panel-input, input, textarea",
        ),
    ];
    const setLocked = async (value: boolean) => {
        lock.locked = value;
        await act(() => panel.eventBus.fire(EDITING_LOCK_CHANGED, { locked: value }));
    };
    const headers = () => [
        ...panel.host.querySelectorAll<HTMLElement>(".bio-properties-panel-group-header"),
    ];
    const select = (element: unknown) => selected.splice(0, selected.length, element);
    return { panel, fields, headers, setLocked, select };
}

describe("EditingLockProvider", () => {
    it("draws every entry disabled once the lock is taken, as new fields", async () => {
        const { panel, fields, setLocked } = await lockablePanel();
        const before = fields();
        expect(before.some((field) => !field.disabled)).toBe(true);

        await setLocked(true);

        const after = fields();
        expect(after.length).toBeGreaterThan(0);
        expect(after.filter((field) => !field.disabled)).toEqual([]);
        // Disabled fields stay readable, so nothing in the panel is inert.
        expect(panel.host.querySelector("[inert]")).toBeNull();
        // Remounted: a field that reads its readonly state only when it mounts follows too.
        expect(after.some((field) => before.includes(field))).toBe(false);
    });

    it("makes the entries inert, and no group header, on a panel whose entries ignore `disabled`", async () => {
        const { panel, fields, headers, setLocked } = await lockablePanel({
            entriesIgnoreDisabled: true,
        });

        await setLocked(true);

        expect(fields().length).toBeGreaterThan(0);
        expect(fields().filter((field) => field.closest("[inert]") === null)).toEqual([]);
        expect(headers().length).toBeGreaterThan(0);
        expect(headers().filter((header) => header.closest("[inert]") !== null)).toEqual([]);
        expect(panel.renderer._container.closest("[inert]")).toBeNull();
    });

    it("makes each entry inert in its own place, so the panel's sibling rules still match", async () => {
        const { panel, setLocked } = await lockablePanel({ entriesIgnoreDisabled: true });
        const placement = () =>
            [...panel.host.querySelectorAll<HTMLElement>("[data-entry-id]")].map(
                (entry) => `${entry.dataset.entryId} in ${entry.parentElement?.className}`,
            );
        const unlocked = placement();

        await setLocked(true);

        expect(placement()).toEqual(unlocked);
        expect(
            [...panel.host.querySelectorAll("[data-entry-id]")].filter(
                (entry) => entry.closest("[inert]") === null,
            ),
        ).toEqual([]);
    });

    it.each([false, true])(
        "draws the entries editable again once the lock is released (entries ignore `disabled`: %s)",
        async (entriesIgnoreDisabled) => {
            const { fields, setLocked } = await lockablePanel({
                locked: true,
                entriesIgnoreDisabled,
            });
            expect(fields().filter((field) => !field.disabled)).toEqual([]);

            await setLocked(false);

            expect(fields().some((field) => !field.disabled)).toBe(true);
            expect(fields().some((field) => field.closest("[inert]") !== null)).toBe(false);
        },
    );

    it("draws a selected label's element", async () => {
        const { panel, setLocked, select } = await lockablePanel();
        select({ id: "Task_1_label", type: "label", labelTarget: panel.shapeOf("Task_1") });

        await setLocked(true);

        expect(panel.control("id").value).toBe("Task_1");
    });

    it("lets the lock's later listeners run when the panel cannot be drawn", async () => {
        const { panel, setLocked, select } = await lockablePanel();
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        let laterListenerRan = false;
        panel.eventBus.on(EDITING_LOCK_CHANGED, 1, () => {
            laterListenerRan = true;
        });
        select({ id: "Orphan_label", type: "label" });

        await setLocked(true);

        expect(laterListenerRan).toBe(true);
        expect(logged).toHaveBeenCalledOnce();
        logged.mockRestore();
    });

    it("keeps the layout the user left the panel in across the remount", async () => {
        const { panel, setLocked } = await lockablePanel();
        const layout = { open: true, groups: { general: { open: false } } };
        panel.eventBus.fire("propertiesPanel.layoutChanged", { layout });

        await setLocked(true);

        expect(panel.renderer._layoutConfig).toEqual(layout);
    });

    // The renderer detaches its container at the destroy; what stays drawn in it is the question.
    it.each([
        { name: "unmounts a panel it remounted", remount: true, drawn: false },
        { name: "leaves a panel it never remounted to the renderer", remount: false, drawn: true },
    ])("$name when the diagram is destroyed", async ({ remount, drawn }) => {
        const { panel, setLocked } = await lockablePanel();
        if (remount) await setLocked(true);

        await act(() => panel.eventBus.fire("diagram.destroy"));

        expect(panel.renderer._container.querySelector("input, textarea") !== null).toBe(drawn);
    });

    it("changes nothing on a surface without the lock", async () => {
        const panel = await renderPanel(XML, "Process_1");
        const provider = new EditingLockProvider(panel.renderer, panel.eventBus, panel.injector);
        const groups = [{ id: "general", entries: [{ id: "name" }] }];

        expect(provider.getGroups({})(groups)).toEqual([
            { id: "general", entries: [{ id: "name" }] },
        ]);
    });
});
