import type CommandStack from "diagram-js/lib/command/CommandStack";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type Selection from "diagram-js/lib/features/selection/Selection";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { createDesigner } from "./composition/createDesigner";
import { createModeler } from "./composition/createModeler";
import { EVENT_BASED_GATEWAY_TARGETS_XML, tagAsCamunda8 } from "./__fixtures__/bpmnXml";
import {
    C7_UNSHOWABLE_XML,
    C8_QUERY_TEMPLATE,
    C8_TEMPLATE_UNSHOWABLE_XML,
    C8_UNSHOWABLE_XML,
    DESIGN_UNSHOWABLE_XML,
} from "./__fixtures__/unshowableValuesXml";
import { editInPopup, openEveryGroup, visitEveryField } from "./testing/panelVisit";
import { afterPaint, mountWithPanel, removeMounts } from "./testing/surfaceMount";

/**
 * The panel library commits what a control shows when it loses the focus. A control
 * cannot show every stored value, so a visit without an edit must not commit.
 */

type Surface = Awaited<ReturnType<typeof createModeler | typeof createDesigner>>;

const surfaces: Surface[] = [];

afterEach(async () => {
    await afterPaint();
    surfaces.splice(0).forEach((surface) => surface.destroy());
    removeMounts();
});

const CASES = [
    {
        panelOf: "Design",
        engine: undefined,
        xml: DESIGN_UNSHOWABLE_XML,
        templates: [],
        field: "name",
    },
    {
        panelOf: "Camunda 7",
        engine: "c7",
        xml: C7_UNSHOWABLE_XML,
        templates: [],
        field: "expression",
    },
    {
        panelOf: "Camunda 8",
        engine: "c8",
        xml: C8_UNSHOWABLE_XML,
        templates: [],
        field: "Task_1-input-0-source",
    },
    {
        panelOf: "Camunda 8 element template",
        engine: "c8",
        xml: C8_TEMPLATE_UNSHOWABLE_XML,
        templates: [C8_QUERY_TEMPLATE],
        field: "custom-entry-example.query-1",
    },
] as const;

async function selectWithOpenGroups(surface: Surface, panel: HTMLElement, elementId: string) {
    const element = surface.getService<ElementRegistry>("elementRegistry").get(elementId)!;
    surface.getService<Selection>("selection").select(element);
    await afterPaint();
    await openEveryGroup(panel);
}

const fieldIn = (panel: HTMLElement, entryId: string) =>
    panel.querySelector<HTMLInputElement>(`[data-entry-id="${entryId}"] input`)!;

function pasteOver(field: HTMLInputElement, text: string): void {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", text);
    field.select();
    field.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
    );
}

describe("a properties panel field left without an edit", () => {
    it.each(CASES)(
        "keeps the stored value in the $panelOf panel",
        async ({ engine, xml, templates, field }) => {
            const { container, panel } = mountWithPanel();
            const options = { propertiesPanel: { parent: panel }, linting: false } as const;
            const surface = engine
                ? await createModeler(container, {
                      ...options,
                      engine,
                      elementTemplates: [...templates],
                  })
                : await createDesigner(container, options);
            surfaces.push(surface);
            await surface.loadDiagram(xml);
            await afterPaint();

            const { visited, changed } = await visitEveryField(surface, panel, [
                "Task_1",
                "Process_1",
            ]);

            expect(visited).toContain(`Task_1/${field}`);
            expect(changed).toEqual([]);
        },
    );

    it.each([
        { input: "typed", enter: () => userEvent.keyboard("x") },
        { input: "pasted", enter: async (field: HTMLInputElement) => pasteOver(field, "pasted") },
    ])(
        "keeps the stored line breaks after $input text was undone in the field",
        async ({ enter }) => {
            const { container, panel } = mountWithPanel();
            const modeler = await createModeler(container, {
                engine: "c7",
                propertiesPanel: { parent: panel },
                linting: false,
            });
            surfaces.push(modeler);
            await modeler.loadDiagram(C7_UNSHOWABLE_XML);
            const stored = await modeler.exportDiagram();
            await selectWithOpenGroups(modeler, panel, "Task_1");

            fieldIn(panel, "expression").focus();
            await enter(fieldIn(panel, "expression"));
            await afterPaint();
            modeler.flushPendingInput();
            await afterPaint();
            expect(await modeler.exportDiagram()).not.toBe(stored);
            modeler.getService<CommandStack>("commandStack").undo();
            await afterPaint();
            fieldIn(panel, "expression").blur();
            await afterPaint();

            expect(await modeler.exportDiagram()).toBe(stored);
        },
    );

    it("still trims a name entered in the pop-up editor", async () => {
        const { container, panel } = mountWithPanel();
        const modeler = await createModeler(container, {
            engine: "c7",
            propertiesPanel: { parent: panel },
            linting: false,
        });
        surfaces.push(modeler);
        await modeler.loadDiagram(C7_UNSHOWABLE_XML);
        await selectWithOpenGroups(modeler, panel, "Task_1");

        await editInPopup(panel, "name", "Approve order{Enter}");

        expect(await modeler.exportDiagram()).toContain('name="Approve order"');
    });

    it("still closes the definition search's list when it is only visited", async () => {
        const { container, panel } = mountWithPanel();
        const modeler = await createModeler(container, {
            engine: "c8",
            propertiesPanel: { parent: panel },
            linting: false,
            capabilities: { definitionSearch: { search: () => Promise.resolve([]) } },
        });
        surfaces.push(modeler);
        await modeler.loadDiagram(tagAsCamunda8(EVENT_BASED_GATEWAY_TARGETS_XML));
        await selectWithOpenGroups(modeler, panel, "Catch_C");
        const search = fieldIn(panel, "messageSearch");

        search.focus();
        await userEvent.keyboard("paid");
        search.blur();
        await expect.poll(() => search.getAttribute("aria-expanded")).toBe("false");

        search.focus();
        await expect.poll(() => search.getAttribute("aria-expanded")).toBe("true");
        search.blur();

        await expect.poll(() => search.getAttribute("aria-expanded")).toBe("false");
    });
});
