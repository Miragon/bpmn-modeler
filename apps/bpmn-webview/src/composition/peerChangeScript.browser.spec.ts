import {
    UpdateOpenScriptEditorsQuery,
    UpdateScriptContentQuery,
} from "@miragon/bpmn-modeler-shared";
import { ScriptAgreement } from "@miragon/bpmn-modeler-core/domain";
import type CommandStack from "diagram-js/lib/command/CommandStack";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { requireElement, selectElement, typeIntoPropertiesField } from "../testing/editorGestures";
import { peerRenames, peerWrites } from "../testing/peerChange";
import { renameElement } from "../testing/peerEdits";
import { PANEL_SYNC_WAIT, pause, settle, untilSyncsSettle } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

// Task_ShipOrder as an inline JavaScript script task, which opens a script tab in VS Code.
const SCRIPT_TASK_XML = C7_ORDER_PROCESS_XML.replace(
    '<bpmn:serviceTask id="Task_ShipOrder" name="Ship order" camunda:class="com.example.ShipOrder">',
    '<bpmn:scriptTask id="Task_ShipOrder" name="Ship order" scriptFormat="javascript">',
).replace(
    "</bpmn:serviceTask>",
    '  <bpmn:script>print("ship")</bpmn:script>\n    </bpmn:scriptTask>',
);
if (!SCRIPT_TASK_XML.includes("<bpmn:scriptTask")) {
    throw new Error("The fixture's Task_ShipOrder changed; make it a script task anew");
}

const SCRIPT_TAB = {
    elementId: "Task_ShipOrder",
    kind: "script-task",
    listenerIndex: undefined,
} as const;

/** A message from the extension host, as VS Code delivers one to the webview. */
function fromHost(query: object): void {
    window.dispatchEvent(new MessageEvent("message", { data: structuredClone(query) }));
}

function scriptSourcesSentToTab(webview: WebviewUnderTest): Array<string | undefined> {
    return webview.host.receivedCommands.flatMap((command) =>
        command.type === "UpdateScriptSourceCommand" ? [command.content] : [],
    );
}

function scriptReportsSentToTab(
    webview: WebviewUnderTest,
): Array<{ content: string | undefined; documentRevision: number | undefined }> {
    return webview.host.receivedCommands.flatMap((command) =>
        command.type === "UpdateScriptSourceCommand"
            ? [{ content: command.content, documentRevision: command.documentRevision }]
            : [],
    );
}

async function typeIntoScriptPopup(text: string): Promise<void> {
    const group = document.querySelector('[data-group-id="group-CamundaPlatform__Script"]');
    const header = group?.querySelector<HTMLElement>(".bio-properties-panel-group-header");
    if (header && !header.classList.contains("open")) await userEvent.click(header);
    // The pop-up button shows while the field has the focus.
    await userEvent.click(requireElement("#bio-properties-panel-scriptValue"));
    await userEvent.click(
        requireElement('[data-entry-id="scriptValue"] .bio-properties-panel-open-feel-popup'),
    );
    await userEvent.type(requireElement(".bio-properties-panel-text-popup textarea"), text);
}

// The pop-up reopens with the kept input rather than writing it into the field.
const PENDING_SCRIPT_INPUT = [
    {
        where: "the script field",
        type: (text: string) => typeIntoPropertiesField("scriptValue", text),
        restoredInto: "#js-properties-panel-mount #bio-properties-panel-scriptValue",
        // Typing into the field replaces its text.
        typedScript: 'print("typed")',
    },
    {
        where: "the script pop-up editor",
        type: typeIntoScriptPopup,
        restoredInto: ".bio-properties-panel-text-popup textarea",
        typedScript: 'print("ship")print("typed")',
    },
];

describe("Task_ShipOrder's inline script when a peer changes the document", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    for (const input of PENDING_SCRIPT_INPUT) {
        it(`hands input typed into ${input.where} to the host`, async () => {
            const opened = await WebviewUnderTest.boot(bootstrap, { xml: SCRIPT_TASK_XML });
            webview = opened;
            await selectElement("Task_ShipOrder");

            await input.type('print("typed")');

            await vi.waitFor(
                () => expect(opened.host.text).toContain('print("typed")'),
                PANEL_SYNC_WAIT,
            );
            expect(opened.host.loggedErrors).toEqual([]);
        });

        it(`re-imports the change while ${input.where} holds unapplied input`, async () => {
            const opened = await WebviewUnderTest.boot(bootstrap, { xml: SCRIPT_TASK_XML });
            webview = opened;
            await selectElement("Task_ShipOrder");
            await input.type('print("typed")');

            const { error } = await peerRenames(opened, "Task_CheckOrder", "Verify order");
            await untilSyncsSettle(opened);

            // bpmn-js reports a clean import with `error: null`.
            expect(error).toBeNull();
            expect(document.querySelectorAll("#js-canvas .djs-shape").length).toBeGreaterThan(0);
            expect(opened.host.text).toContain('name="Verify order"');
            expect(opened.host.loggedErrors).toEqual([]);
        });

        it(`keeps the input ${input.where} held across a peer's change to another task`, async () => {
            const opened = await WebviewUnderTest.boot(bootstrap, { xml: SCRIPT_TASK_XML });
            webview = opened;
            await selectElement("Task_ShipOrder");
            await input.type('print("typed")');

            await peerRenames(opened, "Task_CheckOrder", "Verify order");
            await untilSyncsSettle(opened);
            const focused = document.activeElement;

            expect(opened.host.text).toContain('print("typed")');
            expect(opened.host.text).toContain('name="Verify order"');
            expect(opened.host.loggedErrors).toEqual([]);
            expect(
                opened.host.loggedWarnings.filter((line) => line.startsWith("Dropped ")),
            ).toEqual([]);
            expect(opened.host.lostEdits).toEqual([]);
            expect(focused).toBe(document.querySelector(input.restoredInto));
            expect((focused as HTMLTextAreaElement | null)?.value).toBe(input.typedScript);
        });

        it(`drops the input ${input.where} held when the peer changes the script`, async () => {
            const opened = await WebviewUnderTest.boot(bootstrap, { xml: SCRIPT_TASK_XML });
            webview = opened;
            await selectElement("Task_ShipOrder");
            await input.type('print("typed")');

            await peerWrites(opened, opened.host.text.replace('print("ship")', 'print("peer")'));
            await untilSyncsSettle(opened);

            expect(opened.host.text).toContain('print("peer")');
            expect(opened.host.text).not.toContain('print("typed")');
            expect(opened.host.loggedErrors).toEqual([]);
            expect(
                opened.host.loggedWarnings.filter((line) => line.startsWith("Dropped ")),
            ).toEqual([
                `Dropped "${input.typedScript}" typed into the scriptValue field of Task_ShipOrder: the re-imported diagram changed that field`,
            ]);
        });
    }

    describe("open in a script tab", () => {
        async function openScriptTab(): Promise<WebviewUnderTest> {
            const opened = await WebviewUnderTest.boot(bootstrap, { xml: SCRIPT_TASK_XML });
            webview = opened;
            fromHost(
                new UpdateOpenScriptEditorsQuery([
                    { ...SCRIPT_TAB, fileName: "Task_ShipOrder.js" },
                ]),
            );
            await settle();
            return opened;
        }

        function typeInScriptTab(content: string): void {
            fromHost(
                new UpdateScriptContentQuery(
                    SCRIPT_TAB.elementId,
                    SCRIPT_TAB.kind,
                    SCRIPT_TAB.listenerIndex,
                    content,
                ),
            );
        }

        // The keystroke's edit went out with its change, before the peer's push arrived.
        it("keeps a keystroke the tab sent just before the change", async () => {
            const opened = await openScriptTab();
            typeInScriptTab('print("tab")');
            await settle();

            await peerRenames(opened, "Task_CheckOrder", "Verify order");
            await untilSyncsSettle(opened);

            expect(opened.host.text).toContain('print("tab")');
            expect(scriptSourcesSentToTab(opened)).toEqual([]);
        });

        // A text the page imports while its own keystroke is on its way lacks that keystroke, so the
        // page's next ones clash with it in the merge until the page imports the merge.
        it("keeps what the tab types into a hidden diagram while a peer edits it", async () => {
            const opened = await openScriptTab();
            opened.host.setLatency({ hostToWebviewMs: 5, webviewToHostMs: 5 });
            opened.host.hidePage();
            let script = 'print("ship")';
            for (let keystroke = 0; keystroke < 20; keystroke++) {
                script += "x";
                typeInScriptTab(script);
                if (keystroke % 2 === 0) {
                    opened.host.peerWrite(
                        renameElement(opened.host.text, "Task_CheckOrder", `Check ${keystroke}`),
                    );
                }
                await pause(100);
            }
            await untilSyncsSettle(opened);

            script += "!";
            typeInScriptTab(script);
            await untilSyncsSettle(opened);

            expect(opened.host.text).toContain(`<bpmn:script>${script}</bpmn:script>`);
            expect(opened.host.text).toContain('name="Check 18"');
        });

        // The import of the peer's text drops "a" from the page; the tab, judging the page's reports as
        // the core does, keeps it, and its next keystrokes on the peer's text win over the merge that
        // holds "a", the page's own.
        it("keeps typing in the tab after one peer change crossed its keystroke on a hidden diagram", async () => {
            const opened = await openScriptTab();
            opened.host.setLatency({ hostToWebviewMs: 5, webviewToHostMs: 5 });
            opened.host.hidePage();
            let tab = 'print("ship")';
            let agreement = ScriptAgreement.on(tab);
            const posted: number[] = [];
            let reportsSeen = 0;
            const followTab = (): void => {
                const reports = opened.host.scriptReports;
                for (; reportsSeen < reports.length; reportsSeen++) {
                    const { content, documentRevision, pageEditsFrom, at } = reports[reportsSeen];
                    const { verdict, next } = agreement.report(
                        { revision: documentRevision, content },
                        {
                            pageEditsFrom,
                            editsTakenOnArrival: posted.filter((sent) => sent <= at).length,
                        },
                    );
                    agreement = next;
                    if (verdict === "change" && content !== undefined) tab = content;
                }
            };
            const typeKey = (key: string): void => {
                followTab();
                tab += key;
                agreement = agreement.posted(tab);
                posted.push(performance.now());
                typeInScriptTab(tab);
            };

            typeKey("a");
            opened.host.peerWrite(renameElement(opened.host.text, "Task_CheckOrder", "Check once"));
            for (let keystroke = 0; keystroke < 30; keystroke++) {
                await pause(100);
                typeKey("b");
            }
            await untilSyncsSettle(opened);
            followTab();

            const script = /<bpmn:script>([^<]*)<\/bpmn:script>/.exec(opened.host.text)?.[1];
            expect(script).toBe(tab);
            expect(script).toMatch(/^print\("ship"\)ab{30}$/);
            expect(opened.host.text).toContain('name="Check once"');
        });

        // The keystroke must leave before any import, and the host's merge of it with the waiting
        // text must import in place of that text, which would drop it from the page and the tab.
        it("sends a keystroke the tab types while a peer's text waits for the hidden window", async () => {
            const opened = await openScriptTab();
            opened.host.setLatency({ hostToWebviewMs: 5, webviewToHostMs: 5 });
            opened.host.hidePage();
            opened.host.peerWrite(renameElement(opened.host.text, "Task_CheckOrder", "Check 1"));
            await pause(100);
            opened.host.peerWrite(renameElement(opened.host.text, "Task_CheckOrder", "Check 2"));
            await pause(600);
            const sourcesBefore = scriptSourcesSentToTab(opened).length;

            typeInScriptTab('print("ship")K');
            await untilSyncsSettle(opened);

            expect(opened.host.text).toContain('<bpmn:script>print("ship")K</bpmn:script>');
            expect(opened.host.text).toContain('name="Check 2"');
            expect(scriptSourcesSentToTab(opened).slice(sourcesBefore)).toEqual([]);
            expect(opened.host.lostEdits).toEqual([]);
        });

        // The page imported the peer's change before the core merged the keystroke it synced on the
        // opened text, so it syncs the next keystroke on the peer's text, where its own merged
        // keystroke clashes with it.
        it("keeps a keystroke the tab sends between the page's import of a peer's change and the merge of its last one", async () => {
            const opened = await openScriptTab();
            const releaseWrites = opened.host.holdPageWrites();
            typeInScriptTab('print("ship")a');
            await settle();
            opened.host.peerWrite(
                renameElement(opened.host.text, "Task_CheckOrder", "Verify order"),
            );
            await settle();
            const releasePushes = opened.host.holdPushes();
            releaseWrites();
            await settle();

            typeInScriptTab('print("ship")ab');
            await settle();
            releasePushes();
            await untilSyncsSettle(opened);

            expect(opened.host.text).toContain('<bpmn:script>print("ship")ab</bpmn:script>');
            expect(opened.host.text).toContain('name="Verify order"');
            expect(opened.host.droppedWrites).toEqual([]);
            expect(opened.host.lostEdits).toEqual([]);
        });

        // The core tells a report made on an older text from a change of the script by it.
        it("reports a script a peer's patched change changed at the revision it brings, and one a canvas undo changed at the revision the page holds", async () => {
            const opened = await openScriptTab();
            await peerWrites(opened, opened.host.text.replace('print("ship")', 'print("peer")'));
            await untilSyncsSettle(opened);
            const peerRevision = opened.host.revision;
            typeInScriptTab('print("tab")');
            await untilSyncsSettle(opened);

            opened.surface.get<CommandStack>("commandStack").undo();
            await untilSyncsSettle(opened);

            expect(peerRevision).toBeGreaterThan(0);
            expect(scriptReportsSentToTab(opened)).toEqual([
                { content: 'print("peer")', documentRevision: peerRevision },
                { content: 'print("peer")', documentRevision: peerRevision },
            ]);
        });

        it("writes a keystroke the tab sends after the change into the re-imported task", async () => {
            const opened = await openScriptTab();
            await peerRenames(opened, "Task_CheckOrder", "Verify order");

            typeInScriptTab('print("tab")');
            await untilSyncsSettle(opened);

            const task = opened.surface
                .get<ElementRegistry>("elementRegistry")
                .get("Task_ShipOrder");
            expect((task!.businessObject as { script?: string }).script).toBe('print("tab")');
            expect(opened.host.text).toContain('print("tab")');
            expect(opened.host.text).toContain('name="Verify order"');
            expect(opened.host.loggedErrors).toEqual([]);
        });
    });
});
