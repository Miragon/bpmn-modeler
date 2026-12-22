import "../../styles/default.css";
import "../../styles/themes.css";

import type Canvas from "diagram-js/lib/core/Canvas";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { KEEP_UNDO_XML } from "../../__fixtures__/keepUndoXml";
import {
    HOLDINGS_XML,
    NESTED_POOL_XML,
    PLAIN_DATA_XML,
    REFERENCES_XML,
} from "../../__fixtures__/peerPatchXml";
import { canvasDifferences, canvasSnapshot, withoutOrder } from "../../testing/canvasSnapshot";
import {
    type AnyService,
    closePairs,
    DRAG_CANVAS,
    openModeler,
    overlaysOf,
    Pair,
    pressAndMove,
    reported,
    typeInPanel,
} from "../../__fixtures__/peerPair";
import { settleObserver } from "../../testing/surfaceMount";

/*
 * A peer's added, removed or replaced element, made by a second modeler on our
 * text: the canvas must equal a fresh import of the peer's text, keep what the
 * user holds, and keep only the undo steps whose undo and redo leave the peer's
 * work alone.
 */

afterEach(closePairs);

/** An edit through `modeler`'s modeling, given what looks up its services and elements. */
type Edit = (service: (name: string) => AnyService, element: (id: string) => AnyService) => void;

const edited = async (pair: Pair, edit: Edit): Promise<string> => {
    const service = (name: string) => pair.peer.getService<AnyService>(name);
    edit(service, (id) => service("elementRegistry").get(id));
    return pair.peer.exportDiagram();
};

const editOurs = (pair: Pair, edit: Edit): void =>
    edit(
        (name) => pair.service<AnyService>(name),
        (id) => pair.element(id),
    );

const task = { type: "bpmn:Task" };
const collapsedSubProcess = { type: "bpmn:SubProcess", isExpanded: false };

const appendTask: Edit = (service, element) =>
    service("modeling").appendShape(element("Task_2"), task, { x: 900, y: 480 });
const remove =
    (...ids: string[]): Edit =>
    (service, element) =>
        service("modeling").removeElements(ids.map(element));
const replace =
    (id: string, target: object): Edit =>
    (service, element) =>
        service("bpmnReplace").replaceElement(element(id), target);
const changeId =
    (from: string, to: string): Edit =>
    (service, element) =>
        service("modeling").updateProperties(element(from), { id: to });
const createIn =
    (parent: string, at = { x: 1100, y: 700 }): Edit =>
    (service, element) =>
        service("modeling").createShape(task, at, element(parent));
const messageAdded = (text: string): string =>
    text.replace("</bpmn:process>", '</bpmn:process>\n  <bpmn:message id="Message_New" />');

describe("a peer's added, removed or replaced element patches the canvas", () => {
    const inPool: Readonly<Record<string, Edit>> = {
        "a task appended in a lane": appendTask,
        "a gateway and a task appended in a lane": (service, element) => {
            const gateway = service("modeling").appendShape(
                element("Task_1"),
                { type: "bpmn:ExclusiveGateway" },
                { x: 450, y: 280 },
            );
            service("modeling").appendShape(gateway, task, { x: 620, y: 290 });
        },
        "a gateway removed": remove("Gateway_1"),
        "a host removed with its boundary event": remove("Task_1"),
        "a host replaced": replace("Task_1", { type: "bpmn:UserTask" }),
        "a gateway replaced": replace("Gateway_1", { type: "bpmn:InclusiveGateway" }),
        "a boundary event given another definition": replace("Boundary_1", {
            type: "bpmn:BoundaryEvent",
            eventDefinitionType: "bpmn:ErrorEventDefinition",
        }),
        "a start event given a timer": replace("Start_1", {
            type: "bpmn:StartEvent",
            eventDefinitionType: "bpmn:TimerEventDefinition",
        }),
        "a boundary event added": (service, element) =>
            service("modeling").createShape(
                { type: "bpmn:BoundaryEvent" },
                { x: 410, y: 380 },
                element("Task_2"),
                { attach: true },
            ),
        "a boundary event removed": remove("Boundary_1"),
        "an expanded sub-process removed with its content": remove("Sub_1"),
        "a collapsed sub-process removed with its plane": remove("Collapsed_1"),
        "an expanded sub-process replaced": replace("Sub_1", {
            type: "bpmn:Transaction",
            isExpanded: true,
        }),
        "a sub-process collapsed": (service, element) =>
            service("modeling").toggleCollapse(element("Sub_1")),
        "a sub-process expanded": (service, element) =>
            service("modeling").toggleCollapse(element("Collapsed_1")),
        "a task in a collapsed sub-process's plane": createIn("Collapsed_1_plane", {
            x: 400,
            y: 200,
        }),
        "a collapsed sub-process's plane emptied": remove("Task_C"),
        "a collapsed sub-process appended": (service, element) =>
            service("modeling").appendShape(element("Task_2"), collapsedSubProcess, {
                x: 900,
                y: 480,
            }),
        "nested sub-processes, the inner one collapsed with content": (service, element) => {
            const modeling = service("modeling");
            const expanded = { type: "bpmn:SubProcess", isExpanded: true };
            const outer = modeling.createShape(expanded, { x: 700, y: 700 }, element("Pool_1"));
            const inner = modeling.createShape(expanded, { x: 700, y: 700 }, outer);
            const first = modeling.createShape(task, { x: 640, y: 700 }, inner);
            modeling.appendShape(first, { type: "bpmn:EndEvent" }, { x: 800, y: 700 });
            modeling.toggleCollapse(inner);
        },
        "a flow with a label": (service, element) => {
            const flow = service("modeling").connect(element("Task_2"), element("End_1"));
            service("modeling").updateLabel(flow, "Short cut");
        },
        "a name given to a flow that had none": (service, element) =>
            service("modeling").updateLabel(element("Flow_1"), "Now named"),
        "the name of an event taken away": (service, element) =>
            service("modeling").updateLabel(element("End_1"), ""),
        "a lane added": (service, element) =>
            service("modeling").addLane(element("Lane_B"), "bottom"),
        "a lane split, whose nodes stand in two lanes": (service, element) =>
            service("modeling").splitLane(element("Lane_A"), 2),
        "a lane removed": remove("Lane_B"),
        "a data object with its associations": (service, element) => {
            const modeling = service("modeling");
            const data = modeling.createShape(
                { type: "bpmn:DataObjectReference" },
                { x: 340, y: 270 },
                element("Pool_1"),
            );
            modeling.updateLabel(data, "Order");
            modeling.connect(element("Task_1"), data);
            modeling.connect(data, element("Task_2"));
        },
        "a group with a label": (service, element) => {
            const modeling = service("modeling");
            const group = modeling.createShape(
                { type: "bpmn:Group" },
                { x: 900, y: 700 },
                element("Collaboration_1"),
            );
            modeling.updateLabel(group, "Team");
        },
        "a flow led to another element": (service, element) =>
            service("modeling").reconnectEnd(element("Flow_4"), element("End_1"), {
                x: 790,
                y: 420,
            }),
        "a flow between two new elements in place of its own": (service, element) => {
            const modeling = service("modeling");
            const [first, second] = [300, 700].map((x) =>
                modeling.createShape(task, { x, y: 280 }, element("Pool_1")),
            );
            modeling.reconnectStart(element("Flow_5"), first, { x: 300, y: 280 });
            modeling.reconnectEnd(element("Flow_5"), second, { x: 700, y: 280 });
        },
        "a task moved into a sub-process": (service, element) =>
            service("modeling").moveElements(
                [element("Task_2")],
                { x: 340, y: -230 },
                element("Sub_1"),
            ),
        "an append, a replace and a remove in one text": (service, element) => {
            appendTask(service, element);
            replace("Task_1", { type: "bpmn:ServiceTask" })(service, element);
            remove("End_1")(service, element);
        },
        "an element with a moved label": (service, element) => {
            const modeling = service("modeling");
            const end = modeling.appendShape(
                element("Task_2"),
                { type: "bpmn:EndEvent" },
                { x: 900, y: 480 },
            );
            modeling.updateLabel(end, "Stopped");
            modeling.moveElements([end.label], { x: 40, y: 10 });
        },
    };
    const inProcess: Readonly<Record<string, Edit>> = {
        "a task created on the process": createIn("Process_1"),
        "a named gateway with a default flow": (service, element) => {
            const modeling = service("modeling");
            const gateway = modeling.appendShape(
                element("Task_H"),
                { type: "bpmn:ExclusiveGateway" },
                { x: 480, y: 520 },
            );
            const next = modeling.appendShape(gateway, task, { x: 640, y: 540 });
            modeling.appendShape(gateway, { type: "bpmn:EndEvent" }, { x: 520, y: 800 });
            modeling.updateLabel(gateway, "Which way?");
            modeling.updateProperties(gateway, { default: next.incoming[0].businessObject });
        },
        "a flow removed": remove("Flow_CD"),
        "an annotation with its association": (service, element) => {
            const modeling = service("modeling");
            const note = modeling.createShape(
                { type: "bpmn:TextAnnotation" },
                { x: 330, y: 300 },
                element("Process_1"),
            );
            modeling.updateLabel(note, "Careful");
            modeling.connect(element("Task_H"), note, { type: "bpmn:Association" });
        },
        "a task dropped on a flow": (service, element) =>
            service("modeling").createShape(task, { x: 305, y: 120 }, element("Flow_AB")),
    };
    const cases: readonly (readonly [name: string, xml: string, edit: Edit])[] = [
        ...Object.entries(inPool).map(([name, edit]) => [name, NESTED_POOL_XML, edit] as const),
        ...Object.entries(inProcess).map(([name, edit]) => [name, KEEP_UNDO_XML, edit] as const),
        [
            "every data object and data store removed",
            PLAIN_DATA_XML,
            (service) =>
                service("modeling").removeElements(
                    service("elementRegistry").filter(({ type }: AnyService) =>
                        /Data(Object|Store)Reference/.test(type),
                    ),
                ),
        ],
        [
            "an event that references a message replaced",
            REFERENCES_XML,
            replace("Start_2", {
                type: "bpmn:StartEvent",
                eventDefinitionType: "bpmn:TimerEventDefinition",
            }),
        ],
    ];

    it.each(cases)("patches %s", async (_name, xml, edit) => {
        const pair = await Pair.open(xml);
        const incoming = await edited(pair, edit);

        expect(await pair.reload(incoming)).toBe("patched");

        expect(pair.imports).toEqual([]);
        await pair.expectAsImported(incoming);
    });

    it("lists a node's lanes from the outer one in when the outer one comes last", async () => {
        const pair = await Pair.open();
        const split = await edited(pair, (service, element) =>
            service("modeling").splitLane(element("Lane_B"), 2),
        );
        expect(await pair.reload(split)).toBe("patched");

        const renamed = split.replaceAll('"Lane_B"', '"Lane_Other"');
        expect(renamed).not.toBe(split);
        expect(await pair.reload(renamed)).toBe("patched");
        await pair.expectAsImported(renamed);
    });

    it("patches a boundary event attached to another task", async () => {
        const pair = await Pair.open(HOLDINGS_XML);
        const incoming = (await pair.local.exportDiagram()).replace(
            'attachedToRef="Task_1"',
            'attachedToRef="Task_2"',
        );

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it("patches a name dropped while its label DI stays, and draws the label again when we name it", async () => {
        const pair = await Pair.open();
        const incoming = (await pair.local.exportDiagram()).replace(
            '<bpmn:startEvent id="Start_1" name="Begin">',
            '<bpmn:startEvent id="Start_1">',
        );

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);

        pair.service<AnyService>("modeling").updateLabel(pair.element("Start_1"), "Mine");
        const label = pair.element("Start_1").label!;
        expect(label.hidden).toBeFalsy();
        expect(pair.drawnText(label.id)).toContain("Mine");
    });

    it("patches message flows between filled pools, their ends and the pool they end on", async () => {
        const pair = await Pair.open();
        let pool = "";
        let flow = "";
        const added = await edited(pair, (service, element) => {
            const modeling = service("modeling");
            const shape = modeling.createShape(
                service("elementFactory").createParticipantShape({ isExpanded: true }),
                { x: 600, y: 800 },
                element("Collaboration_1"),
            );
            const first = modeling.createShape(task, { x: 500, y: 800 }, shape);
            const second = modeling.appendShape(first, task, { x: 700, y: 800 });
            const message = { type: "bpmn:MessageFlow" };
            flow = modeling.connect(element("Task_2"), first, message).id;
            modeling.updateLabel(element(flow), "Order");
            modeling.moveElements([element(flow).label], { x: 25, y: 12 });
            modeling.connect(second, element("Pool_1"), message);
            pool = shape.id;
        });
        expect(await pair.reload(added)).toBe("patched");
        await pair.expectAsImported(added);

        const reconnected = await edited(pair, (service, element) => {
            replace("Task_2", { type: "bpmn:UserTask" })(service, element);
            service("modeling").reconnectEnd(element(flow), element(pool), { x: 480, y: 675 });
        });
        expect(await pair.reload(reconnected)).toBe("patched");
        await pair.expectAsImported(reconnected);

        const removed = await edited(pair, remove("Pool_1"));
        expect(await pair.reload(removed)).toBe("patched");
        await pair.expectAsImported(removed);
    });

    // A new DI element without its `$parent` exports alike; bpmn-js's next command would lose it.
    it.each<{ name: string; plant: (shape: AnyService, pair: Pair) => void; change?: Edit }>([
        { name: "a DI element without a parent", plant: (shape) => (shape.di.$parent = undefined) },
        {
            name: "a business object without a parent",
            plant: (shape) => (shape.businessObject.$parent = undefined),
        },
        {
            name: "a DI element that shows another element",
            plant: (shape) => (shape.di.bpmnElement = shape.parent.businessObject),
        },
        {
            name: "an element the registry lacks",
            plant: (shape, pair) => pair.service<AnyService>("elementRegistry").remove(shape),
        },
        {
            name: "a flow without a source",
            plant: (_shape, pair) => (pair.element<AnyService>("Flow_1").source = undefined),
            change: replace("Task_1", { type: "bpmn:UserTask" }),
        },
        {
            name: "a boundary event without a host",
            plant: (_shape, pair) => (pair.element<AnyService>("Boundary_1").host = undefined),
            change: replace("Task_1", { type: "bpmn:UserTask" }),
        },
    ])("imports when the importer leaves $name", async ({ plant, change = appendTask }) => {
        const pair = await Pair.open();
        const importer = pair.service<AnyService>("bpmnImporter");
        const add = importer.add;
        importer.add = (...args: unknown[]) => {
            // Once: the import that follows draws right.
            importer.add = add;
            const drawn = add.apply(importer, args);
            plant(drawn, pair);
            return drawn;
        };
        const incoming = await edited(pair, change);

        expect(await pair.reload(incoming)).toBe("imported");
        await pair.expectAsImported(incoming);
    });

    it.each<{ name: string; change: (text: string) => string }>([
        {
            name: "an append",
            change: (text) =>
                text
                    .replace("</bpmn:process>", '<bpmn:task id="Task_Peer" /></bpmn:process>')
                    .replace(
                        "</bpmndi:BPMNPlane>",
                        '<bpmndi:BPMNShape id="Task_Peer_di" bpmnElement="Task_Peer"><dc:Bounds x="900" y="340" width="100" height="80" /></bpmndi:BPMNShape></bpmndi:BPMNPlane>',
                    ),
        },
        { name: "a rename", change: (text) => text.replace('name="Second"', 'name="Renamed"') },
    ])("patches $name of a writer that leaves out a gateway's marker", async ({ change }) => {
        const pair = await Pair.open();
        const ours = await pair.local.exportDiagram();
        editOurs(pair, (service, element) =>
            service("modeling").updateLabel(element("Task_In"), "Ours"),
        );
        const incoming = change(
            ours.replace(' isMarkerVisible="true"', "").replace('name="Inside"', 'name="Ours"'),
        );
        expect(incoming).not.toContain("isMarkerVisible");

        expect(await pair.reload(incoming)).toBe("patched");

        expect(stackOf(pair).canUndo()).toBe(true);
        const marked = incoming.replace(
            'bpmnElement="Gateway_1"',
            'bpmnElement="Gateway_1" isMarkerVisible="true"',
        );
        await pair.expectAsImported(marked);
    });
});

describe("what a peer's structural change imports on purpose", () => {
    it.each<{ name: string; xml?: string; change: (text: string, pair: Pair) => Promise<string> }>([
        {
            name: "a message, which nothing on the canvas shows",
            change: async (text) => messageAdded(text),
        },
        {
            name: "a process that became a collaboration",
            xml: KEEP_UNDO_XML,
            change: (_text, pair) =>
                edited(pair, (service, element) =>
                    service("modeling").createShape(
                        service("elementFactory").createParticipantShape({ isExpanded: true }),
                        { x: 600, y: 400 },
                        element("Process_1"),
                    ),
                ),
        },
        {
            name: "a new element that holds content of an unknown namespace",
            change: async (_text, pair) =>
                (await edited(pair, appendTask)).replace(
                    /(<bpmn:task id="Activity_[^"]*">)/,
                    '$1\n      <bpmn:extensionElements><x:note xmlns:x="http://example.com/x">Mine</x:note></bpmn:extensionElements>',
                ),
        },
    ])("imports $name", async ({ xml, change }) => {
        const pair = await Pair.open(xml);
        const incoming = await change(await pair.local.exportDiagram(), pair);

        expect(await pair.reload(incoming)).toBe("imported");
        await pair.expectAsImported(incoming);
    });

    it("reports no error for a flow to an element without a shape, as an import does not", async () => {
        const pair = await Pair.open();
        const incoming = (await pair.local.exportDiagram())
            .replace(
                "</bpmn:process>",
                '<bpmn:task id="Task_Bare" /><bpmn:sequenceFlow id="Flow_Bare" sourceRef="Task_2" targetRef="Task_Bare" /></bpmn:process>',
            )
            .replace(
                "</bpmndi:BPMNPlane>",
                '<bpmndi:BPMNEdge id="Flow_Bare_di" bpmnElement="Flow_Bare"><di:waypoint x="425" y="450" /><di:waypoint x="425" y="500" /></bpmndi:BPMNEdge></bpmndi:BPMNPlane>',
            );

        expect(await pair.reload(incoming)).toBe("imported");
        expect(reported).toEqual([]);
    });

    it("shows the sub-processes around the open plane under the names the peer gave them", async () => {
        const pair = await Pair.open();
        editOurs(pair, (service, element) => {
            const inner = service("modeling").createShape(
                collapsedSubProcess,
                { x: 400, y: 200 },
                element("Collapsed_1_plane"),
            );
            service("modeling").updateProperties(inner, { id: "Inner_1", name: "Inner" });
        });
        await pair.peer.loadDiagram(await pair.local.exportDiagram());
        const canvas = pair.service<AnyService>("canvas");
        canvas.setRootElement(canvas.findRoot("Inner_1_plane"));
        const crumbs = () =>
            [...canvas.getContainer().querySelectorAll(".bjs-crumb")].map(
                ({ textContent }: Element) => textContent,
            );
        const nameOuter = (name: string) =>
            edited(pair, (service, element) => {
                service("modeling").updateLabel(element("Collapsed_1"), name);
            });

        await edited(pair, replace("Collapsed_1", { type: "bpmn:Transaction", isExpanded: false }));
        await pair.reload(await nameOuter("Outer A"));
        expect(crumbs()).toEqual(["Process_1", "Outer A", "Inner"]);

        await pair.reload(await nameOuter("Outer B"));
        expect(crumbs()).toEqual(["Process_1", "Outer B", "Inner"]);
        expect(canvas.getRootElement().id).toBe("Inner_1_plane");
    });

    it("patches content added to the open plane, and imports a change that takes the plane away", async () => {
        const pair = await Pair.open();
        const canvas = pair.service<AnyService>("canvas");
        canvas.setRootElement(canvas.findRoot("Collapsed_1_plane"));

        const added = await edited(pair, createIn("Collapsed_1_plane", { x: 400, y: 200 }));
        expect(await pair.reload(added)).toBe("patched");
        expect(canvas.getRootElement().id).toBe("Collapsed_1_plane");

        const removed = await edited(pair, remove("Collapsed_1"));
        expect(await pair.reload(removed)).toBe("imported");
        expect(canvas.getRootElement().id).toBe("Collaboration_1");
    });
});

/** Appends a task, replaces `Task_1` and removes `End_1`; nothing touches `Task_2`'s own content. */
const restructure: Edit = (service, element) => {
    service("modeling").appendShape(element("Gateway_1"), task);
    replace("Task_1", { type: "bpmn:ServiceTask" })(service, element);
    remove("End_1")(service, element);
};

describe("what a structural patch keeps", () => {
    it("shows the content of a visited plane whose sub-process the peer replaced", async () => {
        const pair = await Pair.open(
            NESTED_POOL_XML.replace(
                /(<bpmndi:BPMNShape id="Task_C_di"[^>]*>\s*<dc:Bounds x=")\d+/,
                "$12400",
            ),
        );
        const canvas = pair.service<AnyService>("canvas");
        const drill = (id: string) => canvas.setRootElement(canvas.findRoot(id));
        const showsTask = () => {
            const { x, width } = canvas.viewbox();
            return x <= 2400 && x + width >= 2500;
        };
        drill("Collapsed_1_plane");
        expect(showsTask()).toBe(true);
        drill("Collaboration_1");
        const change = replace("Collapsed_1", { type: "bpmn:Transaction", isExpanded: false });

        expect(await pair.reload(await edited(pair, change))).toBe("patched");

        drill("Collapsed_1_plane");
        expect(showsTask()).toBe(true);
    });

    it("draws the trigger of a collapsed event sub-process as the peer changed it", async () => {
        const pair = await Pair.open(KEEP_UNDO_XML);
        await edit(pair, (service, element) => {
            const modeling = service("modeling");
            const shape = service("elementFactory").createShape({
                type: "bpmn:SubProcess",
                triggeredByEvent: true,
                isExpanded: true,
            });
            const sub = modeling.createShape(shape, { x: 1300, y: 900 }, element("Process_1"));
            const start = modeling.createShape(
                { type: "bpmn:StartEvent", eventDefinitionType: "bpmn:ErrorEventDefinition" },
                { x: 1220, y: 900 },
                sub,
            );
            modeling.updateProperties(start, { id: "Trigger_1" });
            modeling.toggleCollapse(sub);
        });
        // As a peer's text opens it, whose canvas and undo stack are the import's.
        await pair.local.loadDiagram(await pair.local.exportDiagram());
        const incoming = await edited(
            pair,
            replace("Trigger_1", {
                type: "bpmn:StartEvent",
                eventDefinitionType: "bpmn:MessageEventDefinition",
            }),
        );

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it("selects the element that replaces a selected one, and keeps the view", async () => {
        const pair = await Pair.open();
        const canvas = pair.service<Canvas>("canvas");
        canvas.zoom(1.3, { x: 400, y: 300 });
        const viewbox = canvas.viewbox();
        const selection = pair.service<AnyService>("selection");
        selection.select(["Task_1", "Task_2", "End_1"].map((id) => pair.element(id)));

        expect(await pair.reload(await edited(pair, restructure))).toBe("patched");

        expect(selection.get()).toEqual([pair.element("Task_1"), pair.element("Task_2")]);
        expect(pair.element<AnyService>("Task_1").type).toBe("bpmn:ServiceTask");
        expect(canvas.viewbox()).toEqual(viewbox);
    });

    it.each(["Task_1", "End_1"])("closes the pad open on %s, which goes", async (id) => {
        const pair = await Pair.open();
        const contextPad = pair.service<AnyService>("contextPad");
        const old = pair.element(id);
        contextPad.open(old, true);

        expect(await pair.reload(await edited(pair, restructure))).toBe("patched");

        expect(contextPad.isOpen(old)).toBe(false);
        expect(reported).toEqual([]);
    });

    it("frees the id of an element the peer removed", async () => {
        const pair = await Pair.open();
        const { ids } = pair.service<AnyService>("moddle");
        expect(ids.assigned("End_1")).toBeTruthy();

        expect(await pair.reload(await edited(pair, remove("End_1")))).toBe("patched");

        expect(ids.assigned("End_1")).toBeFalsy();
    });

    it("shows the element that replaces the selected one in the panel", async () => {
        const pair = await Pair.open();
        pair.local.selection.selectElementsByIds(["Task_1"]);
        const type = () => document.querySelector(".bio-properties-panel-header-type")?.textContent;
        await expect.poll(type).toBe("Task");

        expect(await pair.reload(await edited(pair, restructure))).toBe("patched");

        await expect.poll(type).toBe("Service Task");
    });

    it.each([true, false])(
        "closes the context pad of an element that is gone, selected: %s",
        async (selected) => {
            const pair = await Pair.open();
            const failed: unknown[] = [];
            const listen = (event: PromiseRejectionEvent | ErrorEvent) => failed.push(event);
            window.addEventListener("unhandledrejection", listen);
            window.addEventListener("error", listen);
            const pad = pair.service<AnyService>("contextPad");
            if (selected) pair.local.selection.selectElementsByIds(["Task_1"]);
            else pad.open(pair.element("Task_1"));
            await settleObserver();
            expect(pad.isOpen()).toBe(true);

            expect(await pair.reload(await edited(pair, remove("Task_1")))).toBe("patched");
            await settleObserver();

            expect(pad.isOpen()).toBe(false);
            expect(failed).toEqual([]);
            window.removeEventListener("unhandledrejection", listen);
            window.removeEventListener("error", listen);
        },
    );

    it("shows an added element in the panel and resolves its template", async () => {
        const pair = await Pair.open();
        const template = { name: "Peer template", id: "com.example.peer" };
        pair.local.setElementTemplates([{ ...template, appliesTo: ["bpmn:Task"], properties: [] }]);
        let id = "";
        const incoming = await edited(pair, (service, element) => {
            const added = service("modeling").appendShape(element("Gateway_1"), task);
            id = added.id;
            service("modeling").updateProperties(added, {
                "name": "Templated",
                "camunda:modelerTemplate": template.id,
            });
        });

        expect(await pair.reload(incoming)).toBe("patched");

        const templates = pair.service<AnyService>("elementTemplates");
        expect(templates.get(pair.element(id))?.name).toBe(template.name);
        pair.local.selection.selectElementsByIds([id]);
        await expect
            .poll(
                () =>
                    document.querySelector<HTMLTextAreaElement>("#bio-properties-panel-name")
                        ?.value,
            )
            .toBe("Templated");
    });

    it("takes our next edit of a peer's element as a fresh import would", async () => {
        const pair = await Pair.open();
        const incoming = await edited(pair, restructure);
        expect(await pair.reload(incoming)).toBe("patched");

        const next: Edit = (service, element) => {
            service("modeling").moveElements([element("Task_1")], { x: 0, y: 30 });
            replace("Task_1", { type: "bpmn:UserTask" })(service, element);
        };
        editOurs(pair, next);
        await pair.peer.loadDiagram(incoming);
        const theirs = await edited(pair, next);

        // Each replace makes up its own DI id.
        const withoutDiIds = (text: string) => text.replaceAll(/ id="Activity_\w+_di"/g, "");
        expect(withoutDiIds(await pair.local.exportDiagram())).toBe(withoutDiIds(theirs));
        undoAll(pair);
        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
    });
});

describe("a running token simulation across a structural patch", () => {
    it("starts over, with a pad on every element, and leaves the text alone", async () => {
        const pair = await Pair.open();
        const failed: unknown[] = [];
        const listen = (event: PromiseRejectionEvent | ErrorEvent) => failed.push(event);
        window.addEventListener("unhandledrejection", listen);
        window.addEventListener("error", listen);
        pair.service<AnyService>("toggleMode").toggleMode(true);
        pair.service<AnyService>("simulationRun").playPause();
        await settleObserver();
        const incoming = await edited(pair, restructure);

        expect(await pair.reload(incoming)).toBe("patched");
        await settleObserver();

        const { active, running } = pair.service<AnyService>("simulationRun").state;
        expect({ active, running }).toEqual({ active: true, running: false });
        const drawn = await openModeler(incoming, 600, 400, true);
        drawn.getService<AnyService>("toggleMode").toggleMode(true);
        expect(overlaysOf(pair.local)).toEqual(overlaysOf(drawn));
        pair.service<AnyService>("toggleMode").toggleMode(false);
        expect(failed).toEqual([]);
        window.removeEventListener("unhandledrejection", listen);
        window.removeEventListener("error", listen);
        await pair.expectAsImported(incoming);
    });
});

describe("input the user holds across a structural change", () => {
    const typed = "Typed, not committed";
    const editorText = () =>
        document.querySelector<HTMLElement>(".djs-direct-editing-content")?.innerText;

    async function typeInLabel(pair: Pair, id: string): Promise<void> {
        pair.service<AnyService>("directEditing").activate(pair.element(id));
        const content = document.querySelector<HTMLElement>(".djs-direct-editing-content")!;
        content.focus();
        await userEvent.fill(content, typed);
    }

    // bpmn-js ends a label edit on every change of the selection, so a dropped element ends it too.
    it.each<{ name: string; other: string; change: Edit; reload: string }>([
        {
            name: "replaced",
            other: "Task_1",
            change: replace("Task_1", { type: "bpmn:UserTask" }),
            reload: "imported",
        },
        { name: "removed", other: "Task_1", change: remove("Task_1"), reload: "imported" },
        {
            name: "whose label the peer cleared",
            other: "End_1_label",
            change: (service, element) => service("modeling").updateLabel(element("End_1"), ""),
            reload: "imported",
        },
        {
            name: "renamed",
            other: "Task_1",
            change: (service, element) => service("modeling").updateLabel(element("Task_1"), "New"),
            reload: "patched",
        },
    ])(
        "keeps a label editor whose element is selected with another one, $name",
        async ({ other, change, reload }) => {
            const pair = await Pair.open();
            pair.local.selection.selectElementsByIds(["Task_2", other]);
            await typeInLabel(pair, "Task_2");

            expect(await pair.reload(await edited(pair, change))).toBe(reload);

            expect(editorText()).toBe(typed);
            pair.service<AnyService>("directEditing").complete();
            expect(pair.element("Task_2").businessObject.name).toBe(typed);
        },
    );

    // Beside the change the input goes on; on a touched element or container the import carries it.
    it.each([
        ["Task_2", restructure, "patched"],
        ["Task_1", restructure, "imported"],
        ["Sub_1", createIn("Sub_1", { x: 620, y: 150 }), "imported"],
    ] as const)("keeps a label editor on %s with its text", async (id, change, reload) => {
        const pair = await Pair.open();
        await typeInLabel(pair, id);

        expect(await pair.reload(await edited(pair, change))).toBe(reload);

        expect(editorText()).toBe(typed);
        pair.service<AnyService>("directEditing").complete();
        expect(pair.element("Task_1").businessObject.$type).toBe(
            change === restructure ? "bpmn:ServiceTask" : "bpmn:Task",
        );
        expect(pair.element(id).businessObject.name).toBe(typed);
    });

    it.each([
        ["Task_2", restructure, "patched"],
        ["Task_1", restructure, "imported"],
        ["Sub_1", createIn("Sub_1", { x: 620, y: 150 }), "imported"],
    ] as const)("keeps panel input that waits for %s", async (id, change, reload) => {
        const pair = await Pair.open();
        await typeInPanel(pair, id, typed);

        expect(await pair.reload(await edited(pair, change))).toBe(reload);

        await settleObserver();
        expect(pair.local.hasPendingInput()).toBe(true);
        pair.local.flushPendingInput();
        expect(pair.element(id).businessObject.name).toBe(typed);
    });

    it("keeps a running drag of another element, which lands", async () => {
        const pair = await Pair.open(NESTED_POOL_XML, DRAG_CANVAS);
        const before = pair.element("Task_2").x;
        const start = await pressAndMove(pair, "Task_2");
        const dragging = pair.service<AnyService>("dragging");
        const context = dragging.context();
        const incoming = await edited(pair, restructure);

        expect(await pair.reload(incoming)).toBe("patched");

        expect(dragging.context()).toBe(context);
        const end = { x: start.x + 80, y: start.y };
        await userEvent.pointer([{ coords: end }]);
        await userEvent.pointer([{ coords: end, keys: "[/MouseLeft]" }]);
        expect(dragging.context()).toBeNull();
        expect(pair.element("Task_2").x).toBeGreaterThan(before);
        undoAll(pair);
        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
    });

    it("imports when a dragged element, one of several, is replaced", async () => {
        const pair = await Pair.open(NESTED_POOL_XML, DRAG_CANVAS);
        pair.local.selection.selectElementsByIds(["Task_2", "Task_1"]);
        await pressAndMove(pair, "Task_2");

        expect(await pair.reload(await edited(pair, restructure))).toBe("imported");

        await userEvent.pointer([{ keys: "[/MouseLeft]" }]);
        expect(reported).toEqual([]);
    });

    it.each([
        ["after another move", 80],
        ["at once", undefined],
    ])(
        "drops a drag into the container the peer left, not the lane it took away, %s",
        async (_when, by) => {
            const pair = await Pair.open(NESTED_POOL_XML, DRAG_CANVAS);
            const start = await pressAndMove(pair, "Task_2");
            expect(pair.service<AnyService>("dragging").context().payload.hover.id).toBe("Lane_B");

            expect(await pair.reload(await edited(pair, remove("Lane_B")))).toBe("imported");

            const end = by && { x: start.x + by, y: start.y };
            if (end) await userEvent.pointer([{ coords: end }]);
            await userEvent.pointer([{ ...(end && { coords: end }), keys: "[/MouseLeft]" }]);
            const parent = pair.element<AnyService>("Task_2").parent;
            expect(pair.element(parent.id)).toBe(parent);
            expect(reported).toEqual([]);
        },
    );

    const startReconnect = (pair: Pair) => {
        const press = new MouseEvent("mousedown", { clientX: 100, clientY: 100, bubbles: true });
        const flow = pair.element<AnyService>("Flow_1");
        pair.service<AnyService>("bendpointMove").start(press, flow, flow.waypoints.length - 1);
        const dragging = pair.service<AnyService>("dragging");
        const over = (id: string, x: number) => {
            dragging.hover({ element: pair.element(id) });
            dragging.move(new MouseEvent("mousemove", { clientX: x, clientY: 150 }), true);
        };
        return { dragging, over };
    };

    it("reconnects a flow to the peer's new shape at its other end", async () => {
        const pair = await Pair.open(NESTED_POOL_XML, DRAG_CANVAS);
        const { dragging, over } = startReconnect(pair);
        over("Task_2", 150);
        expect(dragging.context().data.context.allowed).toBeTruthy();
        const change = replace("Start_1", {
            type: "bpmn:StartEvent",
            eventDefinitionType: "bpmn:TimerEventDefinition",
        });

        expect(await pair.reload(await edited(pair, change))).toBe("imported");

        over("Task_2", 160);
        dragging.end();
        const flow = pair.element<AnyService>("Flow_1");
        expect(flow.target).toBe(pair.element("Task_2"));
        expect(flow.source).toBe(pair.element("Start_1"));
        editOurs(pair, remove("Start_1"));
        expect(await pair.local.exportDiagram()).not.toContain('id="Flow_1"');
    });

    it("selects the element that was selected before a drag and that the peer replaced", async () => {
        const pair = await Pair.open(NESTED_POOL_XML, DRAG_CANVAS);
        pair.local.selection.selectElementsByIds(["Start_1"]);
        const { dragging, over } = startReconnect(pair);
        over("Task_2", 150);
        const change = replace("Start_1", {
            type: "bpmn:StartEvent",
            eventDefinitionType: "bpmn:TimerEventDefinition",
        });

        await pair.reload(await edited(pair, change));
        dragging.cancel();

        expect(pair.service<AnyService>("selection").get()).toEqual([pair.element("Start_1")]);
    });

    it.each([
        ["Task_1", "imported"],
        ["Task_2", "patched"],
    ])("keeps a connection drawn from %s, which starts on a live element", async (id, reload) => {
        const pair = await Pair.open(NESTED_POOL_XML, DRAG_CANVAS);
        const press = new MouseEvent("mousedown", { clientX: 100, clientY: 100, bubbles: true });
        pair.service<AnyService>("connect").start(press, pair.element(id), true);

        const change = replace("Task_1", { type: "bpmn:UserTask" });
        expect(await pair.reload(await edited(pair, change))).toBe(reload);

        const dragging = pair.service<AnyService>("dragging");
        expect(dragging.context().data.context.start).toBe(pair.element(id));
        dragging.cancel();
    });
});

const stackOf = (pair: Pair) => pair.service<AnyService>("commandStack");

function undoAll(pair: Pair): void {
    while (stackOf(pair).canUndo()) stackOf(pair).undo();
}

function redoAll(pair: Pair): void {
    while (stackOf(pair).canRedo()) stackOf(pair).redo();
}

/** Our canvas is what an import of our own export draws, the order of siblings aside. */
async function expectSound(pair: Pair): Promise<void> {
    const text = await pair.local.exportDiagram();
    const ids = [...text.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
    const fresh = await openModeler(text, 600, 400, true);
    // A command leaves `collapsed` unset where the import writes false, and a label on half a pixel.
    const comparable = (modeler: Pair["local"]) =>
        Object.fromEntries(
            Object.entries(withoutOrder(canvasSnapshot(modeler))).map(([id, element]) => [
                id,
                {
                    ...element,
                    collapsed: Boolean(element.collapsed),
                    lanes: element.lanes ?? [],
                    bounds: (element.bounds as number[] | undefined)?.map(Math.round),
                    transform: undefined,
                },
            ]),
        );
    expect(canvasDifferences(comparable(pair.local), comparable(fresh))).toEqual([]);
}

/** Plays our edit, takes `undos` steps back and hands the peer our text. */
async function edit(pair: Pair, ours: Edit, undos = 0): Promise<void> {
    editOurs(pair, ours);
    for (let undo = 0; undo < undos; undo++) stackOf(pair).undo();
    await pair.peer.loadDiagram(await pair.local.exportDiagram());
}

describe("our undo across a peer's structural change", () => {
    it("keeps a step beside the peer's element, whose undo and redo leave it alone", async () => {
        const pair = await Pair.open(KEEP_UNDO_XML);
        await edit(pair, createIn("Process_1"));
        const peers = await edited(pair, createIn("Process_1", { x: 900, y: 500 }));
        const [theirs] = /<bpmn:task id="Activity_[^"]*"/.exec(
            peers.replace(/[\s\S]*?<bpmn:task id="Activity_[^"]*"/, ""),
        )!;

        expect(await pair.reload(peers)).toBe("patched");
        expect(stackOf(pair).canUndo()).toBe(true);
        undoAll(pair);
        expect(await pair.local.exportDiagram()).toContain(theirs);
        await expectSound(pair);
        redoAll(pair);
        await expectSound(pair);
        expect(await pair.local.exportDiagram()).toContain(theirs);
    });

    const slideAlongHost: Edit = (service, element) =>
        service("modeling").moveElements(
            [element("Boundary_1")],
            { x: -20, y: 0 },
            element("Task_1"),
            { attach: true },
        );

    it.each(["undo", "redo"])(
        "leaves an event we slid along its host on the host the peer replaced, %s",
        async (step) => {
            const pair = await Pair.open();
            await edit(pair, slideAlongHost, step === "redo" ? 1 : 0);
            const incoming = await edited(pair, replace("Task_1", { type: "bpmn:UserTask" }));

            expect(await pair.reload(incoming)).toBe("patched");
            (step === "undo" ? undoAll : redoAll)(pair);

            const [event, host] = ["Boundary_1", "Task_1"].map((id) =>
                pair.element<AnyService>(id),
            );
            expect(event.host).toBe(host);
            expect(event.businessObject.attachedToRef).toBe(host.businessObject);
            editOurs(pair, remove("Task_1"));
            expect(await pair.local.exportDiagram()).not.toContain('id="Boundary_1"');
        },
    );

    it("keeps a step beside a host the peer only renamed", async () => {
        const pair = await Pair.open();
        await edit(pair, slideAlongHost);
        const incoming = await edited(pair, (service, element) =>
            service("modeling").updateLabel(element("Task_1"), "Renamed"),
        );

        expect(await pair.reload(incoming)).toBe("patched");
        expect(stackOf(pair).canUndo()).toBe(true);
        undoAll(pair);
        await expectSound(pair);
    });

    // bpmn-js takes a condition off a flow whose new source allows none.
    it("keeps the peer's condition on a flow our replace of its source reconnected", async () => {
        const pair = await Pair.open();
        await edit(pair, replace("Gateway_1", { type: "bpmn:ParallelGateway" }));
        const incoming = await edited(pair, (service, element) => {
            const condition = service("moddle").create("bpmn:FormalExpression", { body: "${ok}" });
            service("modeling").updateProperties(element("Flow_3"), {
                conditionExpression: condition,
            });
        });

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);
        redoAll(pair);

        expect(await pair.local.exportDiagram()).toContain("${ok}");
    });

    it("names the activity the peer replaced from the compensation event we bring back", async () => {
        const pair = await Pair.open(
            NESTED_POOL_XML.replace(
                "</bpmn:process>",
                '<bpmn:intermediateThrowEvent id="Undo_1"><bpmn:compensateEventDefinition id="Compensation_1" activityRef="Task_1" /></bpmn:intermediateThrowEvent></bpmn:process>',
            ).replace(
                "</bpmndi:BPMNPlane>",
                '<bpmndi:BPMNShape id="Undo_1_di" bpmnElement="Undo_1"><dc:Bounds x="900" y="340" width="36" height="36" /></bpmndi:BPMNShape></bpmndi:BPMNPlane>',
            ),
        );
        await edit(pair, remove("Undo_1"));
        const incoming = await edited(pair, replace("Task_1", { type: "bpmn:UserTask" }));

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);

        const event = pair.element<AnyService>("Undo_1");
        const named = event?.businessObject.eventDefinitions[0].activityRef;
        expect(named ?? pair.element<AnyService>("Task_1").businessObject).toBe(
            pair.element<AnyService>("Task_1").businessObject,
        );
    });

    const createGroup: Edit = (service, element) =>
        service("modeling").createShape(
            { type: "bpmn:Group", width: 300, height: 200 },
            { x: 1500, y: 900 },
            element("Process_1"),
        );
    const definitionsOf = (service: (name: string) => AnyService) =>
        service("bpmnjs").getDefinitions();

    it.each<{ name: string; xml?: string; ours: Edit; peers: Edit }>([
        {
            name: "a group the peer added a task in",
            ours: createGroup,
            peers: createIn("Process_1", { x: 1500, y: 900 }),
        },
        {
            name: "a group the peer moved a task into",
            ours: createGroup,
            peers: (service, element) => {
                const { x, y } = element("Task_Z");
                service("modeling").moveElements([element("Task_Z")], {
                    x: 1450 - x,
                    y: 860 - y,
                });
            },
        },
        {
            name: "an error the peer's event names",
            xml: KEEP_UNDO_XML.replace(
                /(<bpmn:endEvent id="End_1"[^>]*?)\s*(\/?)>/,
                (_whole, start: string, empty: string) =>
                    `${start}><bpmn:errorEventDefinition id="Definition_1" />${empty && "</bpmn:endEvent>"}`,
            ),
            ours: (service, element) => {
                const definitions = definitionsOf(service);
                const error = service("moddle").create("bpmn:Error", { id: "Error_Ours" });
                error.$parent = definitions;
                service("modeling").updateModdleProperties(element("End_1"), definitions, {
                    rootElements: [...definitions.rootElements, error],
                });
            },
            peers: (service, element) => {
                const event = element("End_1");
                const errorRef = definitionsOf(service).rootElements.find(
                    ({ id }: AnyService) => id === "Error_Ours",
                );
                const [definition] = event.businessObject.eventDefinitions;
                service("modeling").updateModdleProperties(event, definition, { errorRef });
            },
        },
    ])("leaves no reference to nothing on the undo of $name", async ({ xml, ours, peers }) => {
        const pair = await Pair.open(xml ?? KEEP_UNDO_XML);
        await edit(pair, ours);
        const incoming = await edited(pair, peers);

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);

        const parsed = await pair
            .service<AnyService>("moddle")
            .fromXML(await pair.local.exportDiagram());
        expect(parsed.warnings.map(({ message }: Error) => message)).toEqual([]);
        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
    });

    it("keeps the peer's content of a collapsed sub-process we created", async () => {
        const pair = await Pair.open(KEEP_UNDO_XML);
        let plane = "";
        await edit(pair, (service, element) => {
            const at = { x: 1100, y: 700 };
            const sub = service("modeling").createShape(
                collapsedSubProcess,
                at,
                element("Process_1"),
            );
            plane = `${sub.id}_plane`;
        });
        const incoming = await edited(pair, createIn(plane, { x: 400, y: 200 }));

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);

        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
        await expectSound(pair);
    });

    it("keeps the peer's content of a sub-process we collapsed", async () => {
        const pair = await Pair.open();
        await edit(pair, (service, element) =>
            service("modeling").toggleCollapse(element("Sub_1")),
        );
        const incoming = await edited(pair, createIn("Sub_1_plane", { x: 400, y: 200 }));

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);

        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
        await expectSound(pair);
    });

    it.each<{ name: string; xml: string; ours: Edit; root: string }>([
        {
            name: "removed the only pool",
            xml: NESTED_POOL_XML,
            ours: remove("Pool_1"),
            root: "Process_",
        },
        {
            name: "drew a pool around the process",
            xml: KEEP_UNDO_XML,
            ours: (service, element) =>
                service("modeling").createShape(
                    service("elementFactory").createParticipantShape({ isExpanded: true }),
                    { x: 700, y: 450 },
                    element("Process_1"),
                ),
            root: "Participant_",
        },
    ])("keeps the peer's task after we $name", async ({ xml, ours, root }) => {
        const pair = await Pair.open(xml);
        await edit(pair, ours);
        const parent = pair
            .service<AnyService>("elementRegistry")
            .find(({ id }: AnyService) => id.startsWith(root)).id;
        const incoming = await edited(pair, createIn(parent, { x: 700, y: 450 }));

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);

        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
        await expectSound(pair);
    });

    it("keeps an element we replaced in the lanes the peer split", async () => {
        const pair = await Pair.open();
        await edit(pair, replace("Task_1", { type: "bpmn:UserTask" }));
        const incoming = await edited(pair, (service, element) =>
            service("modeling").splitLane(element("Lane_A"), 2),
        );

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);

        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
        await expectSound(pair);
    });

    it("drops the redo of an element in the plane of a sub-process the peer removed", async () => {
        const pair = await Pair.open();
        await edit(pair, createIn("Collapsed_1_plane", { x: 400, y: 200 }), 1);
        expect(stackOf(pair).canRedo()).toBe(true);
        const incoming = await edited(pair, remove("Collapsed_1"));

        expect(await pair.reload(incoming)).toBe("patched");

        expect(stackOf(pair).canRedo()).toBe(false);
        await pair.expectAsImported(incoming);
    });

    it.each<{ name: string; ours: Edit; id: (id: string, di: string) => [string, string] }>([
        {
            name: "the DI id of the element we deleted",
            ours: remove("Task_2"),
            id: (_id, di) => [di, "Task_2_di"],
        },
        {
            name: "an id the element we deleted contained",
            ours: remove("Sub_1"),
            id: (id) => [id, "Task_In"],
        },
        {
            name: "the id of the element we deleted",
            ours: remove("Task_2"),
            id: (id) => [id, "Task_2"],
        },
        {
            name: "the id our element had before we changed it",
            ours: changeId("Task_2", "Task_Ours"),
            id: (id) => [id, "Task_2"],
        },
    ])("brings no id back twice when the peer took $name", async ({ ours, id }) => {
        const pair = await Pair.open();
        await edit(pair, ours);
        let added = "";
        const text = await edited(pair, (service, element) => {
            added = service("modeling").appendShape(element("Task_1"), task).id;
        });
        const [from, to] = id(added, `${added}_di`);
        const incoming = text.replaceAll(new RegExp(`(["/>])${from}(["<])`, "g"), `$1${to}$2`);
        expect(incoming).toContain(`id="${to}"`);

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);

        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
        await expectSound(pair);
    });

    it("brings no id twice by the redo of our id change when the peer took the new id", async () => {
        const pair = await Pair.open();
        await edit(pair, changeId("Task_2", "Task_Ours"), 1);
        let added = "";
        const text = await edited(pair, (service, element) => {
            added = service("modeling").appendShape(element("Task_1"), task).id;
        });
        const incoming = text.replaceAll(new RegExp(`(["/>])${added}(["<])`, "g"), "$1Task_Ours$2");

        expect(await pair.reload(incoming)).toBe("patched");
        redoAll(pair);

        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
        await expectSound(pair);
    });

    it("keeps an event in the lane the peer listed it in, which a redo of our lane split would take it out of", async () => {
        const member = "\n        <bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>";
        const intoLower = (text: string) =>
            text.replace(/(<bpmn:lane id="Lane_B"[^>]*>)/, `$1${member}`);
        // Drawn in the upper lane, so our split puts it right.
        const pair = await Pair.open(intoLower(NESTED_POOL_XML.replace(member, "")));
        await edit(pair, (service, element) => service("modeling").splitLane(element("Lane_A"), 2));
        const incoming = intoLower(await pair.local.exportDiagram());

        expect(await pair.reload(incoming)).toBe("patched");
        undoAll(pair);
        redoAll(pair);

        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(incoming));
    });

    it("patches the peer's append after we moved a labelled event in a pool", async () => {
        const pair = await Pair.open();
        await edit(pair, (service, element) => {
            service("modeling").moveElements([element("End_1")], { x: 20, y: 10 });
            service("modeling").moveElements([element("Gateway_1_label")], { x: 10, y: 10 });
        });
        // Clear of the pool's border, which an append below it would move.
        const incoming = await edited(pair, (service, element) =>
            service("modeling").appendShape(element("Task_2"), task, { x: 900, y: 420 }),
        );

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
        expect(stackOf(pair).canUndo()).toBe(true);
        undoAll(pair);
        await expectSound(pair);
    });

    it("keeps one element when we delete it and the peer brings it back", async () => {
        const pair = await Pair.open(KEEP_UNDO_XML);
        const before = await pair.local.exportDiagram();
        await edit(pair, remove("Task_F"));

        expect(await pair.reload(before)).toBe("patched");
        undoAll(pair);

        expect(await pair.local.exportDiagram()).toBe(await pair.ourSerialization(before));
        await expectSound(pair);
    });

    it("keeps the peer's element with the id of one we took back", async () => {
        const pair = await Pair.open(KEEP_UNDO_XML);
        editOurs(pair, createIn("Process_1"));
        const text = await pair.local.exportDiagram();
        const id = /<bpmn:task id="(Activity_[^"]*)" \/>/.exec(text)![1]!;
        stackOf(pair).undo();

        const theirs = text.replace(
            `<bpmn:task id="${id}" />`,
            `<bpmn:userTask id="${id}" name="Peer" />`,
        );
        expect(await pair.reload(theirs)).toBe("patched");
        redoAll(pair);

        expect(pair.element<AnyService>(id).type).toBe("bpmn:UserTask");
        await expectSound(pair);
    });

    it("undoes our other step after the peer deletes our element and brings it back", async () => {
        const pair = await Pair.open(KEEP_UNDO_XML);
        let made = "";
        await edit(pair, (service, element) => {
            const modeling = service("modeling");
            made = modeling.createShape(task, { x: 1100, y: 700 }, element("Process_1")).id;
            modeling.updateLabel(element("Task_A"), "Ours");
        });
        const withIt = await pair.local.exportDiagram();

        expect(await pair.reload(await edited(pair, remove(made)))).toBe("patched");
        expect(await pair.reload(withIt)).toBe("patched");
        undoAll(pair);

        expect(pair.element("Task_A").businessObject.name).toBe("A");
        expect(pair.element(made)).toBeDefined();
        await expectSound(pair);
        redoAll(pair);
        expect(pair.element("Task_A").businessObject.name).toBe("Ours");
        await expectSound(pair);
    });
});
