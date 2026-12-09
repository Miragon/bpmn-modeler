import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { IMPORT_THROTTLE_MIN_MS } from "@miragon/bpmn-modeler-editor-chrome";
import {
    type Command,
    DmnFileQuery,
    DocumentFlushedCommand,
    FlushDocumentQuery,
    type Query,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";
import { createModeler, type DmnModelerHandle, type DmnView } from "@miragon/dmn-modeler";

import { DmnDocumentSession } from "./documentSession";

// jsdom cannot render the DRD or its properties panel, so the switches stay between
// decision views.
const DECISIONS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="Definitions_1" name="Definitions" namespace="http://camunda.org/schema/1.0/dmn">
  <decision id="Decision_Table" name="Check amount">
    <decisionTable id="DecisionTable_1">
      <input id="Input_1">
        <inputExpression id="InputExpression_1" typeRef="string"><text>amount</text></inputExpression>
      </input>
      <output id="Output_1" typeRef="string" />
      <rule id="Rule_1">
        <inputEntry id="InputEntry_1"><text>"low"</text></inputEntry>
        <outputEntry id="OutputEntry_1"><text>"approve"</text></outputEntry>
      </rule>
    </decisionTable>
  </decision>
  <decision id="Decision_Literal" name="Limit">
    <literalExpression id="LiteralExpression_1" expressionLanguage="javascript"><text>1000</text></literalExpression>
  </decision>
</definitions>`;

const HOST_REVISION = 6;

const innerTextDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText");

interface OpenSession {
    session: DmnDocumentSession;
    modeler: DmnModelerHandle;
    posted: (Command | Query)[];
}

let opened: OpenSession | undefined;

async function openSession(): Promise<OpenSession> {
    const posted: (Command | Query)[] = [];
    const session = new DmnDocumentSession(
        { postMessage: (message) => posted.push(message) },
        { acquire: () => undefined, release: () => undefined },
    );
    const container = document.createElement("main");
    const panel = document.createElement("aside");
    document.body.append(container, panel);
    const modeler = await createModeler(container, {
        propertiesPanel: { parent: panel },
        theme: "light",
        onContentChanged: () => session.scheduleSync(),
    });
    session.attachModeler(modeler);
    const initialImport = session.openInitialDocument();
    await session.receiveHostFile(new DmnFileQuery(DECISIONS_XML, HOST_REVISION));
    await initialImport;
    opened = { session, modeler, posted };
    return opened;
}

async function openViewOf(modeler: DmnModelerHandle, elementId: string): Promise<void> {
    const view = modeler.getViews().find((candidate) => candidate.id === elementId);
    if (!view) throw new Error(`no view for ${elementId}`);
    await modeler.openView(view);
}

function typeInto(label: string, text: string): void {
    const editable = document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
    if (!editable) throw new Error(`no editable labelled ${label}`);
    editable.textContent = text;
    editable.dispatchEvent(new Event("input", { bubbles: true }));
}

interface ViewManager {
    open(view: DmnView): Promise<unknown>;
}

// Through dmn-js's own manager, as its "View DRD" button does, not through the handle.
function switchInsideDmnJs(modeler: DmnModelerHandle, elementId: string): void {
    const view = modeler.getViews().find((candidate) => candidate.id === elementId);
    if (!view) throw new Error(`no view for ${elementId}`);
    void modeler.getService<ViewManager>("_parent").open(view);
}

const syncedContents = (posted: (Command | Query)[]) =>
    posted
        .filter((message) => message instanceof SyncDocumentCommand)
        .map((message) => message.content);

const flushReplies = (posted: (Command | Query)[]) =>
    posted.filter((message) => message instanceof DocumentFlushedCommand);

// A save already wrote a literal-expression text applied after the switch, so
// only the decision-table edits pin the save.
const decisionTableEditsBeforeViewSwitch = [
    {
        edit: "a decision-table rule annotation",
        viewId: "Decision_Table",
        nextViewId: "Decision_Literal",
        label: "Annotation",
        typed: "Checks the amount",
    },
    {
        edit: "the decision-table name",
        viewId: "Decision_Table",
        nextViewId: "Decision_Literal",
        label: "Decision name",
        typed: "Check the amount",
    },
];

const editsBeforeViewSwitch = [
    ...decisionTableEditsBeforeViewSwitch,
    {
        edit: "a non-FEEL literal-expression text",
        viewId: "Decision_Literal",
        nextViewId: "Decision_Table",
        label: "Literal expression editor",
        typed: "amount * 2",
    },
];

describe("DmnDocumentSession input typed just before a dmn view switch", () => {
    beforeAll(() => {
        // dmn-js's content-editable reads innerText, which jsdom does not implement.
        Object.defineProperty(HTMLElement.prototype, "innerText", {
            configurable: true,
            get(this: HTMLElement) {
                return this.textContent ?? "";
            },
            set(this: HTMLElement, value: string) {
                this.textContent = value;
            },
        });
    });

    afterAll(() => {
        if (innerTextDescriptor) {
            Object.defineProperty(HTMLElement.prototype, "innerText", innerTextDescriptor);
        } else {
            delete (HTMLElement.prototype as { innerText?: string }).innerText;
        }
    });

    afterEach(() => {
        vi.useRealTimers();
        opened?.session.dispose();
        opened = undefined;
        document.body.replaceChildren();
    });

    it.each(editsBeforeViewSwitch)(
        "syncs $edit typed before the switch",
        async ({ viewId, nextViewId, label, typed }) => {
            const { modeler, posted } = await openSession();
            await openViewOf(modeler, viewId);
            vi.useFakeTimers();

            typeInto(label, typed);
            switchInsideDmnJs(modeler, nextViewId);
            await vi.runAllTimersAsync();

            expect(modeler.getActiveView()?.id).toBe(nextViewId);
            expect(syncedContents(posted)).toEqual([expect.stringContaining(typed)]);
        },
    );

    it.each(decisionTableEditsBeforeViewSwitch)(
        "sends $edit with the switch, so a save right after it finds nothing left",
        async ({ viewId, nextViewId, label, typed }) => {
            const { session, modeler, posted } = await openSession();
            await openViewOf(modeler, viewId);
            vi.useFakeTimers();

            typeInto(label, typed);
            switchInsideDmnJs(modeler, nextViewId);
            await vi.advanceTimersByTimeAsync(0);
            await session.respondToFlush(new FlushDocumentQuery(3));

            expect(syncedContents(posted)).toEqual([expect.stringContaining(typed)]);
            expect(flushReplies(posted)).toEqual([
                new DocumentFlushedCommand(3, undefined, "clean", HOST_REVISION),
            ]);
        },
    );

    it("writes a decision-table annotation on a close right after the switch", async () => {
        const { session, modeler, posted } = await openSession();
        await openViewOf(modeler, "Decision_Table");
        vi.useFakeTimers();

        typeInto("Annotation", "Checks the amount");
        switchInsideDmnJs(modeler, "Decision_Literal");
        await vi.advanceTimersByTimeAsync(0);
        await session.respondToFlush(new FlushDocumentQuery(4, true, true));

        expect(flushReplies(posted)).toEqual([
            new DocumentFlushedCommand(
                4,
                expect.stringContaining("Checks the amount"),
                "flushed",
                HOST_REVISION,
            ),
        ]);
    });

    // The import clears the table, which applies the cell's pending input as a command while
    // the import runs; the typed value lands in the model the import then replaces.
    it("sends cell input a host update's import applies once, after the import, at the new revision", async () => {
        const { session, modeler, posted } = await openSession();
        await openViewOf(modeler, "Decision_Table");
        vi.useFakeTimers();
        typeInto("Annotation", "Typed while the peer wrote");

        const received = session.receiveHostFile(
            new DmnFileQuery(DECISIONS_XML.replace("Check amount", "Check the sum"), 7),
        );
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
        await received;
        await vi.advanceTimersByTimeAsync(0);

        const syncs = posted.filter((message) => message instanceof SyncDocumentCommand);
        expect(syncs).toEqual([
            expect.objectContaining({
                content: expect.stringContaining("Check the sum"),
                documentRevision: 7,
            }),
        ]);
        expect(syncs[0].content).not.toContain("Typed while the peer wrote");
    });
});
