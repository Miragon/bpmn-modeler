import "../../styles/default.css";

import Viewer from "bpmn-js/lib/Viewer";
import type Canvas from "diagram-js/lib/core/Canvas";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { createDesigner } from "../../composition/createDesigner";
import { createModeler } from "../../composition/createModeler";
import { createViewer } from "../../composition/createViewer";
import {
    MESSAGE_FLOWS_BETWEEN_POOLS_XML,
    tagAsCamunda7,
    tagAsCamunda8,
    TASK_GATEWAY_SCRIPT_XML,
} from "../../__fixtures__/bpmnXml";
import {
    mountCanvas,
    mountWithPanel,
    removeMounts,
    settleObserver,
} from "../../testing/surfaceMount";
import { DIAGRAM_TEXT_GUARD } from "../domain/diagramTextGuardName";
import type { DiagramTextGuard } from "../port/diagramTextGuard";
import { KernelDiagramTextGuard } from "./diagramTextGuard";
import { isReadableBy } from "./diagramTextReadability";
import { redrawDiagram } from "./diagramReloads";

/**
 * The import guard on every real surface: on the texts below it rejects what
 * bpmn-js's own import rejects and accepts what it draws, and a rejected text
 * leaves no trace on the canvas.
 */

interface Surface {
    getService<T>(name: string): T;
    loadDiagram(xml: string): Promise<{ warnings: unknown[] }>;
    reloadDiagram(xml: string): Promise<{ warnings: unknown[] }>;
    exportDiagram(): Promise<string>;
    destroy(): void;
}

interface Moddle {
    fromXML(xml: string, type: string): Promise<unknown>;
}

const VALID = TASK_GATEWAY_SCRIPT_XML;

const BROKEN_TEXTS: readonly { name: string; xml: string }[] = [
    {
        name: "a text cut inside a tag",
        xml: VALID.slice(0, VALID.indexOf("<bpmn:scriptTask") + 20),
    },
    {
        name: "a text with conflict markers",
        xml: VALID.replace(
            '    <bpmn:task id="Task_1" name="A">',
            '<<<<<<< HEAD\n    <bpmn:task id="Task_1" name="A">\n=======\n    <bpmn:task id="Task_1" name="B">\n>>>>>>> peer',
        ),
    },
    {
        name: "a text without a diagram",
        xml: VALID.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/, ""),
    },
    {
        name: "a text without a process",
        xml: VALID.replace(/\s*<bpmn:process[\s\S]*<\/bpmn:process>/, ""),
    },
    {
        name: "a second diagram whose plane shows a task",
        xml: VALID.replace(
            "</bpmndi:BPMNDiagram>",
            '</bpmndi:BPMNDiagram>\n  <bpmndi:BPMNDiagram id="BPMNDiagram_2"><bpmndi:BPMNPlane id="BPMNPlane_2" bpmnElement="Task_1" /></bpmndi:BPMNDiagram>',
        ).replace(/<bpmndi:BPMNDiagram id="BPMNDiagram_1">[\s\S]*?<\/bpmndi:BPMNDiagram>\s*/, ""),
    },
    {
        name: "a text cut inside the definitions start tag",
        xml: tagAsCamunda7(VALID).slice(
            0,
            tagAsCamunda7(VALID).indexOf("modeler:executionPlatform=") - 1,
        ),
    },
    { name: "a document that is no BPMN", xml: "<not-bpmn/>" },
    { name: "an empty text", xml: "" },
    {
        name: "a process whose id is empty",
        xml: VALID.replace('<bpmn:process id="Process_1"', '<bpmn:process id=""'),
    },
    {
        name: "a process without an id",
        xml: VALID.replace('<bpmn:process id="Process_1"', "<bpmn:process"),
    },
    {
        name: "a plane that names no element and shows the process as a shape",
        xml: VALID.replace(
            '<bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">',
            '<bpmndi:BPMNPlane id="BPMNPlane_1">\n      <bpmndi:BPMNShape id="Process_1_di" bpmnElement="Process_1"><dc:Bounds x="0" y="0" width="600" height="300" /></bpmndi:BPMNShape>',
        ),
    },
];

const PLANE_WITHOUT_ELEMENT = VALID.replace(
    '<bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">',
    '<bpmndi:BPMNPlane id="BPMNPlane_1">',
);

const DEFINITIONS_START = VALID.slice(
    VALID.indexOf("<bpmn:definitions"),
    VALID.indexOf(">", VALID.indexOf("<bpmn:definitions")) + 1,
);

const LANES_XML = `<?xml version="1.0" encoding="UTF-8"?>
${DEFINITIONS_START}
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_1"><bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef></bpmn:lane>
    </bpmn:laneSet>
    <bpmn:task id="Task_1" name="A" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true"><dc:Bounds x="0" y="0" width="600" height="250" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_1_di" bpmnElement="Lane_1" isHorizontal="true"><dc:Bounds x="30" y="0" width="570" height="250" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="100" y="80" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const COLLAPSED_SUBPROCESS_XML = `<?xml version="1.0" encoding="UTF-8"?>
${DEFINITIONS_START}
  <bpmn:process id="Process_1">
    <bpmn:subProcess id="Sub_1"><bpmn:task id="Inner_1" /></bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="false"><dc:Bounds x="100" y="80" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="BPMNDiagram_2">
    <bpmndi:BPMNPlane id="BPMNPlane_2" bpmnElement="Sub_1">
      <bpmndi:BPMNShape id="Inner_1_di" bpmnElement="Inner_1"><dc:Bounds x="100" y="80" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const SUBPROCESS_PLANE_FIRST_XML = COLLAPSED_SUBPROCESS_XML.replace(
    /(\s*<bpmndi:BPMNDiagram id="BPMNDiagram_1">[\s\S]*?<\/bpmndi:BPMNDiagram>)(\s*<bpmndi:BPMNDiagram id="BPMNDiagram_2">[\s\S]*?<\/bpmndi:BPMNDiagram>)/,
    "$2$1",
);

const READABLE_TEXTS: readonly { name: string; xml: string }[] = [
    { name: "the text as loaded", xml: VALID },
    { name: "a Camunda 7 text", xml: tagAsCamunda7(VALID) },
    { name: "a Camunda 8 text", xml: tagAsCamunda8(VALID) },
    { name: "a plane that names no element", xml: PLANE_WITHOUT_ELEMENT },
    { name: "a pool with a lane", xml: LANES_XML },
    { name: "two pools", xml: MESSAGE_FLOWS_BETWEEN_POOLS_XML },
    { name: "a collapsed subprocess on its own plane", xml: COLLAPSED_SUBPROCESS_XML },
    { name: "a collapsed subprocess whose plane comes first", xml: SUBPROCESS_PLANE_FIRST_XML },
];

/** Every prefix of `xml` that ends at a tag's end, the whole text included. */
function cutsAtTagEnds(xml: string): string[] {
    const cuts: string[] = [];
    for (let end = xml.indexOf(">"); end !== -1; end = xml.indexOf(">", end + 1)) {
        cuts.push(xml.slice(0, end + 1));
    }
    return cuts;
}

type Create = (mount: { container: HTMLElement; panel: HTMLElement }) => Promise<Surface>;

const SURFACES: readonly { name: string; editable: boolean; create: Create }[] = [
    {
        name: "the C7 modeler",
        editable: true,
        create: ({ container, panel }) =>
            createModeler(container, {
                engine: "c7",
                propertiesPanel: { parent: panel },
                linting: false,
            } as Parameters<typeof createModeler>[1]) as unknown as Promise<Surface>,
    },
    {
        name: "the C8 modeler",
        editable: true,
        create: ({ container, panel }) =>
            createModeler(container, {
                engine: "c8",
                propertiesPanel: { parent: panel },
                linting: false,
            } as Parameters<typeof createModeler>[1]) as unknown as Promise<Surface>,
    },
    {
        name: "the designer",
        editable: true,
        create: ({ container, panel }) =>
            createDesigner(container, {
                propertiesPanel: { parent: panel },
            } as Parameters<typeof createDesigner>[1]) as unknown as Promise<Surface>,
    },
    {
        name: "the viewer",
        editable: false,
        create: ({ container }) => createViewer(container) as unknown as Promise<Surface>,
    },
];

const opened: Surface[] = [];
const bystanders: Viewer[] = [];

async function open(create: Create, xml = VALID): Promise<Surface> {
    const surface = await create(mountWithPanel(600, 400));
    opened.push(surface);
    await surface.loadDiagram(xml);
    await settleObserver();
    return surface;
}

afterEach(() => {
    for (const surface of opened.splice(0)) surface.destroy();
    for (const viewer of bystanders.splice(0)) viewer.destroy();
    removeMounts();
});

function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
        () => undefined,
        (error: unknown) => error,
    );
}

/**
 * A bare bpmn-js with the surface's moddle extensions: an import bypassing the
 * guard on the surface itself would blank it and break its panel.
 */
async function bystanderOf(surface: Surface): Promise<Viewer> {
    const bpmnjs = new Viewer({
        container: mountCanvas(),
        moddleExtensions: surface.getService<ConstructorParameters<typeof Viewer>[0] & object>(
            "config",
        ).moddleExtensions,
    });
    bystanders.push(bpmnjs);
    await bpmnjs.importXML(VALID);
    return bpmnjs;
}

function guardOf(surface: Surface): KernelDiagramTextGuard {
    return new KernelDiagramTextGuard(surface.getService<Moddle>("moddle"), () => {
        throw new Error("the dry run broke");
    });
}

/** What the canvas shows and holds, to compare before and after a rejected text. */
async function traceOf(surface: Surface, editable: boolean) {
    const canvas = surface.getService<Canvas>("canvas");
    const selection = surface.getService<{ get(): Shape[] }>("selection");
    const commandStack = editable
        ? surface.getService<{ _stack: unknown[]; _stackIdx: number }>("commandStack")
        : undefined;
    return {
        root: canvas.getRootElement(),
        viewbox: { ...canvas.viewbox(), inner: undefined, outer: undefined },
        selected: selection.get().map((element) => element.id),
        stack: commandStack && [commandStack._stack.length, commandStack._stackIdx],
        exported: await surface.exportDiagram(),
    };
}

describe.each(SURFACES)("the import guard on $name", ({ create, editable }) => {
    it.each([
        ...BROKEN_TEXTS.map((text) => ({ ...text, readable: false })),
        ...READABLE_TEXTS.map((text) => ({ ...text, readable: true })),
    ])("agrees with bpmn-js's import on $name", async ({ xml, readable }) => {
        const surface = await open(create);
        const bpmnjs = await bystanderOf(surface);

        const verdict = await guardOf(surface).inspect(xml);
        const upstream = await rejectionOf(bpmnjs.importXML(xml));

        expect(upstream instanceof Error).toBe(!readable);
        expect(verdict).toMatchObject(readable ? { kind: "accepted", xml } : { kind: "rejected" });
    });

    it("answers isReadableBy with the surface's own guard", async () => {
        const surface = await open(create);
        const inspect = vi.spyOn(
            surface.getService<DiagramTextGuard>(DIAGRAM_TEXT_GUARD),
            "inspect",
        );

        await expect(isReadableBy(surface, VALID)).resolves.toBe(true);
        await expect(isReadableBy(surface, "<not-bpmn/>")).resolves.toBe(false);
        expect(inspect).toHaveBeenCalledTimes(2);
    });

    it("answers a blank text unreadable without asking the guard: it has nothing to draw", async () => {
        const surface = await open(create);
        const inspect = vi.spyOn(
            surface.getService<DiagramTextGuard>(DIAGRAM_TEXT_GUARD),
            "inspect",
        );

        await expect(isReadableBy(surface, "")).resolves.toBe(false);
        await expect(isReadableBy(surface, "  \n")).resolves.toBe(false);
        await expect(isReadableBy(surface, undefined)).resolves.toBe(false);
        expect(inspect).not.toHaveBeenCalled();
    });

    it("leaves a flow node in its lane once, as bpmn-js's import does", async () => {
        const surface = await open(create);

        await surface.reloadDiagram(LANES_XML);

        const task = surface
            .getService<{ get(id: string): { businessObject: { lanes?: { id: string }[] } } }>(
                "elementRegistry",
            )
            .get("Task_1");
        expect(task.businessObject.lanes?.map((lane) => lane.id)).toEqual(["Lane_1"]);
    });

    it.each(BROKEN_TEXTS)("leaves no trace of $name on a reload or a load", async ({ xml }) => {
        const surface = await open(create);
        if (editable) {
            surface
                .getService<{ select(element: unknown): void }>("selection")
                .select(
                    surface
                        .getService<{ get(id: string): unknown }>("elementRegistry")
                        .get("Task_1"),
                );
            surface
                .getService<{ updateLabel(element: unknown, text: string): void }>("modeling")
                .updateLabel(
                    surface
                        .getService<{ get(id: string): unknown }>("elementRegistry")
                        .get("Gateway_1"),
                    "Undoable",
                );
        }
        surface.getService<Canvas>("canvas").viewbox({ x: 40, y: 20, width: 600, height: 400 });
        const before = await traceOf(surface, editable);
        const events: string[] = [];
        const eventBus = surface.getService<{ on(event: string, listener: () => void): void }>(
            "eventBus",
        );
        for (const event of [
            "import.parse.start",
            "import.done",
            "diagram.clear",
            "commandStack.changed",
            "canvas.viewbox.changed",
        ]) {
            eventBus.on(event, () => events.push(event));
        }

        const reloaded = await rejectionOf(surface.reloadDiagram(xml));
        const loaded = await rejectionOf(surface.loadDiagram(xml));

        expect(reloaded).toMatchObject({ code: "unreadableText" });
        expect(loaded).toMatchObject({ code: "unreadableText" });
        expect((reloaded as Error).message).not.toContain("[object Object]");
        expect(events).toEqual([]);
        expect(await traceOf(surface, editable)).toEqual(before);
    });

    it("parses an accepted text once", async () => {
        const surface = await open(create);
        const parse = vi.spyOn(surface.getService<Moddle>("moddle"), "fromXML");
        const parseStarts = vi.fn();
        surface
            .getService<{ on(event: string, listener: () => void): void }>("eventBus")
            .on("import.parse.start", parseStarts);

        await redrawDiagram(surface, VALID.replace('name="A"', 'name="Renamed"'));

        expect(parse).toHaveBeenCalledTimes(1);
        expect(parseStarts).toHaveBeenCalledTimes(1);
    });

    it("still logs bpmn-js's correction of a plane that names no element", async () => {
        const surface = await open(create);

        const { warnings } = await surface.reloadDiagram(PLANE_WITHOUT_ELEMENT);

        expect(warnings).toContainEqual(
            expect.objectContaining({
                message: expect.stringContaining("correcting missing bpmnElement"),
            }),
        );
    });
});

describe("the import guard on a text cut at each tag's end", () => {
    it.each([
        { name: "a process", xml: tagAsCamunda7(VALID) },
        { name: "two pools", xml: MESSAGE_FLOWS_BETWEEN_POOLS_XML },
        { name: "a pool with a lane", xml: LANES_XML },
        { name: "a collapsed subprocess", xml: COLLAPSED_SUBPROCESS_XML },
    ])("agrees with bpmn-js's import on each cut of $name", async ({ xml }) => {
        const surface = await open(SURFACES[0].create);
        const guard = guardOf(surface);
        const bpmnjs = await bystanderOf(surface);
        const disagreements: string[] = [];

        for (const cut of cutsAtTagEnds(xml)) {
            const rejected = (await guard.inspect(cut)).kind === "rejected";
            const upstreamRejected = (await rejectionOf(bpmnjs.importXML(cut))) instanceof Error;
            if (rejected !== upstreamRejected) disagreements.push(cut.slice(-80));
        }

        expect(disagreements).toEqual([]);
    });
});

describe("the import guard and an open label editor", () => {
    it("leaves the editor open with its text when a rejected text arrives", async () => {
        const surface = await open(SURFACES[0].create);
        const directEditing = surface.getService<{
            activate(element: unknown): boolean;
            isActive(): boolean;
        }>("directEditing");
        directEditing.activate(
            surface.getService<{ get(id: string): unknown }>("elementRegistry").get("Task_1"),
        );
        const content = document.querySelector<HTMLElement>(".djs-direct-editing-content")!;
        content.focus();
        await userEvent.fill(content, "Typed");

        await rejectionOf(surface.reloadDiagram(BROKEN_TEXTS[2].xml));
        await rejectionOf(surface.reloadDiagram(BROKEN_TEXTS[0].xml));

        expect(directEditing.isActive()).toBe(true);
        expect(content.textContent).toBe("Typed");
    });

    it("names the import warnings of a rejected text by their message, ten at most", async () => {
        const surface = await open(SURFACES[0].create);

        const rejection = (await rejectionOf(surface.reloadDiagram(BROKEN_TEXTS[3].xml))) as Error;

        expect(rejection.message).toMatch(/^The text has no diagram the editor can draw: /);
        expect(rejection.message).toContain("\n- unresolved reference <Task_1>");
        expect(rejection.message).toMatch(/\n- and \d+ more$/);
    });
});
