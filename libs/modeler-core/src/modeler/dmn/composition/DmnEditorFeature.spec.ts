import { describe, expect, it, vi } from "vitest";

import {
    DMN_EDITOR_COMMAND_TYPES,
    DmnFileQuery,
    DmnModelerSettingQuery,
    GetDmnFileCommand,
    GetDmnModelerSettingCommand,
    GetPropertiesPanelStateCommand,
    LanguageQuery,
    LogErrorCommand,
    PropertiesPanelStateQuery,
    SetPropertiesPanelStateCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";

import { DocumentRendering } from "../../../editorSession/domain/documentRendering";
import { DocumentFlushService } from "../../../editorSession/service/DocumentFlushService";
import {
    DocumentRenderParticipant,
    HostDrivenSessionParticipant,
} from "../../../editorSession/service/DocumentRenderParticipant";
import { MessageRoute } from "../../../editorSession/service/WebviewMessageRouter";
import { createTestHost, HANDLED, ignored, routesOf, TestHostOptions } from "../../../testing";
import { DmnSettingsParticipant } from "../service/DmnSettingsParticipant";
import { DmnEditorFeature } from "./DmnEditorFeature";

const DECISION = "/work/decision.dmn";
const DMN_XML = '<definitions id="first"/>';
const EDITED_DMN_XML = '<definitions id="edited"/>';

const FULL_HOST_ROUTES: Record<(typeof DMN_EDITOR_COMMAND_TYPES)[number], MessageRoute> = {
    SyncDocumentCommand: HANDLED,
    DocumentFlushedCommand: HANDLED,
    LogWarningCommand: HANDLED,
    LogErrorCommand: HANDLED,
    RequestFocusCommand: HANDLED,
    GetDmnFileCommand: HANDLED,
    GetDmnModelerSettingCommand: HANDLED,
    GetPropertiesPanelStateCommand: HANDLED,
    SetPropertiesPanelStateCommand: HANDLED,
};

function createFeature({
    rendering = "host-driven",
    keepsPanelState = false,
    settings,
}: {
    rendering?: DocumentRendering;
    keepsPanelState?: boolean;
    settings?: TestHostOptions["settings"];
} = {}) {
    const host = createTestHost({ settings });
    const pendingEdits = { serve: vi.fn(), flushIntoDocument: vi.fn(), release: vi.fn() };
    const feature = new DmnEditorFeature(
        {
            store: host.store,
            documents: host.documents,
            settings: host.settings,
            notifier: host.notifier,
        },
        {
            rendering,
            documentSync: {
                flushes: new DocumentFlushService(host.store, host.notifier),
                pendingEdits,
                droppedEdits: host.droppedEdits,
            },
            propertiesPanelState: keepsPanelState ? host.propertiesPanelState : undefined,
        },
    );
    const open = (content = DMN_XML) =>
        host.openSession(DECISION, [...feature.participants], { content, router: feature.router });
    return { host, feature, pendingEdits, open };
}

describe("DmnEditorFeature", () => {
    it.each([
        { keepsPanelState: true, routes: FULL_HOST_ROUTES },
        {
            keepsPanelState: false,
            routes: {
                ...FULL_HOST_ROUTES,
                SetPropertiesPanelStateCommand: ignored(
                    "the host does not keep the panel visibility",
                ),
            },
        },
    ])(
        "routes every DMN editor command (keeps the panel choice: $keepsPanelState)",
        ({ keepsPanelState, routes }) => {
            const { feature } = createFeature({ keepsPanelState });

            expect(routesOf(feature.router, DMN_EDITOR_COMMAND_TYPES)).toEqual(routes);
        },
    );

    it.each<{ rendering: DocumentRendering; render: unknown }>([
        { rendering: "on-host-document-change", render: DocumentRenderParticipant },
        { rendering: "host-driven", render: HostDrivenSessionParticipant },
    ])("runs the render participant, then the settings ($rendering)", ({ rendering, render }) => {
        const { feature } = createFeature({ rendering });

        expect(feature.participants).toHaveLength(2);
        expect(feature.participants[0]).toBeInstanceOf(render);
        expect(feature.participants[1]).toBeInstanceOf(DmnSettingsParticipant);
    });

    it("renders the document with its revision when the webview asks for it", async () => {
        const { open, feature } = createFeature();
        const editor = await open();

        await feature.router.dispatch(new GetDmnFileCommand(), editor.id);

        expect(editor.postedOfType<DmnFileQuery>("DmnFileQuery")).toEqual([
            new DmnFileQuery(DMN_XML, 0),
        ]);
    });

    it("writes an edit of the webview into the document", async () => {
        const { open, feature } = createFeature();
        const editor = await open();

        await feature.router.dispatch(new SyncDocumentCommand(EDITED_DMN_XML, 0), editor.id);

        expect(editor.content).toBe(EDITED_DMN_XML);
    });

    it("sends the color theme and the language when the webview asks for its settings", async () => {
        const { open, feature } = createFeature({
            settings: { colorTheme: "light", language: "de" },
        });
        const editor = await open();

        await feature.router.dispatch(new GetDmnModelerSettingCommand(), editor.id);

        expect(editor.postedOfType<DmnModelerSettingQuery>("DmnModelerSettingQuery")).toEqual([
            new DmnModelerSettingQuery({ colorTheme: "light" }),
        ]);
        await vi.waitFor(() =>
            expect(editor.postedOfType<LanguageQuery>("LanguageQuery")).toEqual([
                new LanguageQuery("de"),
            ]),
        );
    });

    it.each([
        { keepsPanelState: false, stored: undefined, visible: true },
        { keepsPanelState: true, stored: false, visible: false },
    ])(
        "answers the panel request with the visibility the host keeps (keeps: $keepsPanelState)",
        async ({ keepsPanelState, stored, visible }) => {
            const { host, open, feature } = createFeature({ keepsPanelState });
            if (stored !== undefined) host.propertiesPanelState.visible = stored;
            const editor = await open();

            await feature.router.dispatch(new GetPropertiesPanelStateCommand(), editor.id);

            expect(
                editor.postedOfType<PropertiesPanelStateQuery>("PropertiesPanelStateQuery"),
            ).toEqual([new PropertiesPanelStateQuery(visible)]);
            expect(feature.initialPanelVisible()).toBe(visible);
        },
    );

    it("stores the panel visibility the webview chose on a host that keeps it", async () => {
        const { host, open, feature } = createFeature({ keepsPanelState: true });
        const editor = await open();

        await feature.router.dispatch(new SetPropertiesPanelStateCommand(false), editor.id);

        await vi.waitFor(() => expect(host.propertiesPanelState.visible).toBe(false));
    });

    it("has the pending edits flush serve .dmn files through its document service", () => {
        const { feature, pendingEdits } = createFeature();

        expect(pendingEdits.serve).toHaveBeenCalledWith(".dmn", feature.dmnService);
    });

    it("tags a log line of the webview with the file name", async () => {
        const { host, open, feature } = createFeature();
        const editor = await open();

        await feature.router.dispatch(new LogErrorCommand("boom"), editor.id);

        expect(host.notifier.logged("error")).toEqual([
            expect.stringContaining("[webview:decision.dmn] boom"),
        ]);
    });

    it.each<{ rendering: DocumentRendering; renders: number }>([
        { rendering: "on-host-document-change", renders: 1 },
        { rendering: "host-driven", renders: 0 },
    ])(
        "re-renders on a host document change only when it owns rendering ($rendering)",
        async ({ rendering, renders }) => {
            const { open } = createFeature({ rendering });
            const editor = await open();

            editor.changeDocument(EDITED_DMN_XML);
            await new Promise((resolve) => setTimeout(resolve, 0));

            expect(editor.postedOfType<DmnFileQuery>("DmnFileQuery")).toHaveLength(renders);
        },
    );
});
