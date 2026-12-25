import { describe, expect, it } from "vitest";

import {
    ApplyElementIdsQuery,
    CloseElementIdReviewQuery,
    ElementIdProposalsCommand,
    ElementIdProposalsQuery,
    FocusElementQuery,
} from "@miragon/bpmn-modeler-shared";
import type { ElementIdRow } from "@miragon/bpmn-modeler-types";

import { createTestHost } from "../../../testing";
import type { ElementIdReviewView } from "../domain/elementIdReviewView";
import type { ElementIdReviewPort } from "../port/bpmnPorts";
import { ElementIdReviewService } from "./ElementIdReviewService";

const SWITCH_MODE = "Switch to Design or Implement mode to generate IDs from names.";
const SHOW_ORDER = "Show order.bpmn to change its IDs.";

function createService() {
    const host = createTestHost();
    const editor = host.openEditor("/work/diagram.bpmn");
    const service = new ElementIdReviewService(host.store, host.notifier);
    return { service, host, editor, notifier: host.notifier };
}

describe("ElementIdReviewService on a host without a review panel", () => {
    it("says the editor cannot show the review, and asks no editor for its rows", async () => {
        const { service, editor, notifier } = createService();

        await service.generate(editor.id);

        expect(notifier.infos).toEqual([
            "This editor cannot show the review of IDs generated from names. Use Generate from name under an element's ID.",
        ]);
        expect(editor.posted).toEqual([]);
    });
});

class RecordingReviewPanel implements ElementIdReviewPort {
    readonly shown: ElementIdReviewView[] = [];
    closed = 0;
    focused = 0;

    show(view: ElementIdReviewView): void {
        this.shown.push(view);
    }

    close(): void {
        this.closed++;
    }

    focus(): void {
        this.focused++;
    }

    get last(): ElementIdReviewView | undefined {
        return this.shown.at(-1);
    }
}

const ROWS: ElementIdRow[] = [
    {
        id: "Process_1",
        name: "Order fulfilment",
        type: "bpmn:Process",
        kind: "process",
        status: "unchecked",
        newId: "orderFulfilment",
        clash: false,
        shownId: "Process_1",
        startsUnchecked: true,
    },
    {
        id: "Activity_1",
        name: "Check stock",
        type: "bpmn:ServiceTask",
        kind: "activity",
        status: "rename",
        newId: "serviceTask_checkStock",
        clash: false,
        shownId: "Activity_1",
        startsUnchecked: false,
    },
];

const LISTED = new ElementIdProposalsCommand("listed", ROWS);

function createPanelService() {
    const host = createTestHost();
    const editor = host.openEditor("/work/order.bpmn");
    const panel = new RecordingReviewPanel();
    const service = new ElementIdReviewService(host.store, host.notifier, panel);
    return { service, host, editor, panel, notifier: host.notifier };
}

async function openReview() {
    const setUp = createPanelService();
    await setUp.service.generate(setUp.editor.id);
    await setUp.service.reportProposals(setUp.editor.id, LISTED);
    setUp.editor.posted.length = 0;
    return setUp;
}

describe("ElementIdReviewService with the host's own review panel", () => {
    it("asks the editor the command targets for the review's rows", async () => {
        const { service, host, editor, panel } = createPanelService();
        const other = host.openEditor("/work/other.bpmn");

        await service.generate(editor.id);

        expect(editor.posted).toEqual([new ElementIdProposalsQuery(null)]);
        expect(other.posted).toEqual([]);
        expect(panel.shown).toEqual([]);
    });

    it("rejects for an editor that is not open, so the host can ask for a diagram", async () => {
        const { service, editor, notifier } = createPanelService();

        await expect(service.generate("file:///work/closed.bpmn")).rejects.toThrow(
            "No editor found for id: file:///work/closed.bpmn",
        );

        expect(editor.posted).toEqual([]);
        expect(notifier.infos).toEqual([]);
    });

    it("shows the rows the editor lists, under the diagram's file name", async () => {
        const { panel } = await openReview();

        expect(panel.last).toMatchObject({
            title: "order.bpmn",
            renameCount: 1,
            groups: [
                { id: "process", checked: false },
                { id: "activity", checked: true },
            ],
        });
    });

    it("brings the panel up with the first rows and each time Generate runs again", async () => {
        const { service, editor, panel } = await openReview();
        expect(panel.focused).toBe(1);

        await service.generate(editor.id);
        await service.reportProposals(editor.id, LISTED);

        expect(panel.focused).toBe(2);
    });

    it("tells an editor whose review it is not to stop listing", async () => {
        const { service, host, panel } = await openReview();
        const other = host.openEditor("/work/other.bpmn");

        await service.reportProposals(other.id, LISTED);

        expect(panel.shown).toHaveLength(1);
        expect(other.posted).toEqual([new CloseElementIdReviewQuery()]);
    });

    it("tells a page that still lists without a review, as after a bridge respawn, to stop", async () => {
        const { service, editor, panel } = createPanelService();

        await service.reportProposals(editor.id, LISTED);

        expect(panel.shown).toEqual([]);
        expect(editor.posted).toEqual([new CloseElementIdReviewQuery()]);
    });

    it("shows a change of a checkbox at once and asks the editor for the new rows", async () => {
        const { service, editor, panel } = await openReview();

        await service.setChecked(["Activity_1"], false);

        expect(panel.last?.renameCount).toBe(0);
        expect(editor.posted).toEqual([new ElementIdProposalsQuery(["Process_1", "Activity_1"])]);
    });

    it("keeps a row unchecked when a listing the page sent before the click arrives after it", async () => {
        const { service, editor, panel } = await openReview();

        await service.setChecked(["Activity_1"], false);
        await service.reportProposals(editor.id, LISTED);
        editor.posted.length = 0;
        await service.apply();

        expect(panel.last?.renameCount).toBe(0);
        expect(editor.posted).toEqual([new ApplyElementIdsQuery(["Process_1", "Activity_1"])]);
    });

    it("renames the checked rows and closes the panel once the editor has", async () => {
        const { service, editor, panel } = await openReview();

        await service.apply();
        await service.reportApplied(editor.id);
        await service.reportProposals(editor.id, LISTED);

        expect(editor.posted).toEqual([
            new ApplyElementIdsQuery(["Process_1"]),
            new CloseElementIdReviewQuery(),
        ]);
        expect(panel.closed).toBe(1);
        expect(panel.shown).toHaveLength(1);
    });

    it("discards the review: the panel closes and the editor stops listing", async () => {
        const { service, editor, panel } = await openReview();

        await service.discard();

        expect(panel.closed).toBe(1);
        expect(editor.posted).toEqual([new CloseElementIdReviewQuery()]);
    });

    it("reveals a row's element in its editor", async () => {
        const { service, editor } = await openReview();

        await service.reveal("Activity_1");

        expect(editor.posted).toEqual([new FocusElementQuery("Activity_1")]);
    });

    it("tells the user to switch modes when the review cannot open, shows no panel and stops the editor listing", async () => {
        const { service, editor, panel, notifier } = createPanelService();
        await service.generate(editor.id);
        editor.posted.length = 0;

        await service.reportProposals(editor.id, new ElementIdProposalsCommand("unsupported", []));
        await service.reportProposals(editor.id, LISTED);

        expect(notifier.infos).toEqual([SWITCH_MODE]);
        expect(panel.shown).toEqual([]);
        expect(editor.posted).toEqual([
            new CloseElementIdReviewQuery(),
            new CloseElementIdReviewQuery(),
        ]);
    });

    it("closes the first diagram's panel when the review moves to a diagram that cannot change IDs", async () => {
        const { service, host, panel, notifier } = await openReview();
        const viewer = host.openEditor("/work/viewer.bpmn");

        await service.generate(viewer.id);
        await service.reportProposals(viewer.id, new ElementIdProposalsCommand("unsupported", []));

        expect(panel.closed).toBe(1);
        expect(notifier.infos).toEqual([SWITCH_MODE]);
    });

    it("says so in the panel when the editor switches to View mode during the review", async () => {
        const { service, editor, panel, notifier } = await openReview();

        await service.reportProposals(editor.id, new ElementIdProposalsCommand("unsupported", []));

        expect(panel.last).toMatchObject({ message: SWITCH_MODE, groups: [], renameCount: 0 });
        expect(notifier.infos).toEqual([]);
    });

    it("keeps the choices of an unloaded editor and asks the user to show it", async () => {
        const { service, editor, panel } = await openReview();
        editor.page = "unloaded";

        await service.setChecked(["Activity_1"], false);
        await service.apply();
        editor.page = "shown";
        await service.resume(editor.id);

        expect(panel.last?.message).toBe("Show order.bpmn to change its IDs.");
        expect(editor.posted).toEqual([new ElementIdProposalsQuery(["Process_1", "Activity_1"])]);
    });

    // A park blanks the page once it flushed its edits; a rename it took meanwhile would go with it.
    describe("renaming on a hidden page whose park flushes", () => {
        async function parkingReview() {
            const opened = await openReview();
            opened.editor.hidePage({ keep: true });
            const session = opened.host.store.captureEditorSession(opened.editor.id)!;
            opened.host.store.beginPark(opened.editor.id, session);
            return { ...opened, session };
        }

        it("renames on the page once the park gave up and kept it", async () => {
            const { service, host, editor, session } = await parkingReview();

            const applying = service.apply();
            await Promise.resolve();
            const postedDuringFlush = [...editor.posted];
            host.store.abortPark(editor.id, session);
            await applying;

            expect(postedDuringFlush).toEqual([]);
            expect(editor.posted).toEqual([new ApplyElementIdsQuery(["Process_1"])]);
        });

        it("asks the user to show the diagram once the park blanked its page", async () => {
            const { service, host, editor, panel, session } = await parkingReview();

            const applying = service.apply();
            await Promise.resolve();
            host.store.completePark(editor.id, session);
            await applying;

            expect(editor.posted).toEqual([]);
            expect(panel.last?.message).toBe("Show order.bpmn to change its IDs.");
        });
    });

    // The page would apply the rename to an older text than the core's write and sync it over that write.
    describe("renaming on a live page that has not imported the core's last write", () => {
        async function behindReview() {
            const opened = await openReview();
            const { host, editor } = opened;
            host.store.pageImported(editor.id, 0, 1200);
            editor.hidePage({ keep: true });
            const session = host.store.captureEditorSession(editor.id)!;
            host.store.markHostDocumentUpdated(editor.id);
            host.store.coreHandledEdit(editor.id, session);
            editor.showPage();
            return opened;
        }

        it("renames on the page once it imported the core's text, and asks the user for nothing", async () => {
            const { service, host, editor, panel } = await behindReview();

            const applying = service.apply();
            await Promise.resolve();
            const postedBeforeImport = [...editor.posted];
            host.store.pageImported(editor.id, 1, 1200);
            await applying;

            expect({
                messages: panel.shown.map(({ message }) => message),
                postedBeforeImport,
                posted: editor.posted,
            }).toEqual({
                messages: expect.not.arrayContaining([SHOW_ORDER]),
                postedBeforeImport: [],
                posted: [new ApplyElementIdsQuery(["Process_1"])],
            });
        });

        it("renames nothing on a page that imported only an older text", async () => {
            const { service, host, editor } = await behindReview();

            const applying = service.apply();
            host.store.pageImported(editor.id, 0, 1200);
            await Promise.resolve();
            await Promise.resolve();

            expect(editor.posted).toEqual([]);
            host.store.pageImported(editor.id, 1, 1200);
            await applying;
            expect(editor.posted).toEqual([new ApplyElementIdsQuery(["Process_1"])]);
        });

        it("asks the user to show the diagram once the page restarted meanwhile", async () => {
            const { service, host, editor, panel } = await behindReview();

            const applying = service.apply();
            await Promise.resolve();
            host.store.reload(editor.id);
            await applying;

            expect(editor.posted.filter((m) => m instanceof ApplyElementIdsQuery)).toEqual([]);
            expect(panel.last?.message).toBe("Show order.bpmn to change its IDs.");
        });

        it("asks the user to show the diagram once a park blanked the page meanwhile", async () => {
            const { service, host, editor, panel } = await behindReview();
            editor.hidePage({ keep: true });

            const applying = service.apply();
            await Promise.resolve();
            const session = host.store.captureEditorSession(editor.id)!;
            host.store.beginPark(editor.id, session);
            host.store.completePark(editor.id, session);
            await applying;

            expect(editor.posted).toEqual([]);
            expect(panel.last?.message).toBe("Show order.bpmn to change its IDs.");
        });

        it("renames nothing once the editor closed meanwhile", async () => {
            const { service, host, editor } = await behindReview();

            const applying = service.apply();
            await Promise.resolve();
            host.store.unregister(editor.id, host.store.captureEditorSession(editor.id)!);
            await applying;

            expect(editor.posted).toEqual([]);
        });
    });

    it("asks a restarted page for the rows again, and no page without a review", async () => {
        const { service, host, editor } = await openReview();
        const other = host.openEditor("/work/other.bpmn");

        await service.resume(editor.id);
        await service.resume(other.id);

        expect(editor.posted).toEqual([new ElementIdProposalsQuery(["Process_1"])]);
        expect(other.posted).toEqual([]);
    });

    it("keeps the choices when the review runs again on the same diagram", async () => {
        const { service, editor } = await openReview();
        await service.setChecked(["Activity_1"], false);
        editor.posted.length = 0;

        await service.generate(editor.id);

        expect(editor.posted).toEqual([new ElementIdProposalsQuery(["Process_1", "Activity_1"])]);
    });

    it("moves the review to another diagram, and the first one stops listing", async () => {
        const { service, host, editor } = await openReview();
        const other = host.openEditor("/work/other.bpmn");

        await service.generate(other.id);

        expect(editor.posted).toEqual([new CloseElementIdReviewQuery()]);
        expect(other.posted).toEqual([new ElementIdProposalsQuery(null)]);
    });

    it("closes the panel when the review's editor closes", async () => {
        const { service, host, editor, panel } = await openReview();

        service.end(host.openEditor("/work/other.bpmn").id);
        service.end(editor.id);

        expect(panel.closed).toBe(1);
    });

    it("has no review to act on for a host without a panel", async () => {
        const { service, editor } = createService();

        await service.apply();
        await service.discard();
        await service.reveal("Activity_1");

        expect(editor.posted).toEqual([]);
    });
});
