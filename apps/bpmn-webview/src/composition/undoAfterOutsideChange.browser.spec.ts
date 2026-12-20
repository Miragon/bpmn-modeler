import type CommandStack from "diagram-js/lib/command/CommandStack";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { undoHistoryResetText } from "@miragon/bpmn-modeler-editor-chrome";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import {
    focusCanvasByClick,
    labelText,
    pressWithControl,
    requireElement,
    selectElement,
} from "../testing/editorGestures";
import { onTextTaken, peerRenames, peerWrites } from "../testing/peerChange";
import { nameIn, renameElement, setDocumentation, toggleCompensation } from "../testing/peerEdits";
import { settle, SYNC_WAIT, untilSyncsSettle } from "../testing/syncTiming";
import { type BootWebviewOptions, WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * Ctrl+Z runs the editor's own undo history, never the host's undo of the
 * shared document: the page keeps the chord from the host's window. An
 * outside change the page imports empties that history; one it patches in
 * drops only the steps that hold what it changed. The first undo or redo that
 * then finds nothing says why, once.
 */

interface LabelModeling {
    updateLabel(element: Shape, label: string): void;
}

const OWN = "Task_ShipOrder";
const PEER = "Task_CheckOrder";
const OUTSIDE_CHANGE_HINT = undoHistoryResetText("outsideChange");

describe("undo in the BPMN editor after an outside change", () => {
    let webview: WebviewUnderTest | undefined;
    let stopWatchingWindow: (() => void) | undefined;

    afterEach(() => {
        stopWatchingWindow?.();
        webview?.dispose();
        webview = undefined;
    });

    async function boot(options: BootWebviewOptions = {}): Promise<WebviewUnderTest> {
        webview = await WebviewUnderTest.boot(bootstrap, options);
        return webview;
    }

    /** Every history chord that reached the frame's window, where VS Code forwards it to its undo. */
    function historyKeysAtWindow(): string[] {
        const reached: string[] = [];
        const listener = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) {
                reached.push(event.key);
            }
        };
        window.addEventListener("keydown", listener);
        stopWatchingWindow = () => window.removeEventListener("keydown", listener);
        return reached;
    }

    /** How often the page showed the hint, counted from now on. */
    function hintsShown(): { readonly count: number; text(): string } {
        const hint = requireElement<HTMLElement>(".undo-history-hint");
        const shown = { count: 0, text: () => hint.textContent ?? "" };
        new MutationObserver(() => {
            if (!hint.hidden) shown.count++;
        }).observe(hint, { childList: true });
        return shown;
    }

    /** How many texts the surface took, imported or patched in, counted from now on. */
    function importsDone(): { readonly count: number } {
        const done = { count: 0 };
        onTextTaken(webview!.surface, () => {
            done.count++;
        });
        return done;
    }

    function commandStack(): CommandStack {
        if (!webview) throw new Error("No webview is live");
        return webview.surface.get<CommandStack>("commandStack");
    }

    /** A peer's documentation with a marker it draws, which the canvas patch does not cover, so the page imports it. */
    function peerDocuments(documentation: string) {
        const text = toggleCompensation(webview!.host.text, PEER);
        return peerWrites(webview!, setDocumentation(text, PEER, documentation));
    }

    async function renameOnCanvas(elementId: string, name: string): Promise<void> {
        if (!webview) throw new Error("No webview is live");
        const syncsBefore = webview.host.syncs.length;
        const shape = webview.surface.get<ElementRegistry>("elementRegistry").get(elementId);
        webview.surface.get<LabelModeling>("modeling").updateLabel(shape as Shape, name);
        await vi.waitFor(() => expect(webview!.host.syncs.length).toBe(syncsBefore + 1), SYNC_WAIT);
    }

    it("lets an import of the host's text empty the editor's own history, and remembers that", async () => {
        const { host } = await boot();
        await renameOnCanvas(OWN, "Pack order");
        expect(commandStack().canUndo()).toBe(true);
        expect(host.getState()?.hadUndoHistory).toBe(true);

        await peerDocuments("Checked by hand");

        expect(commandStack().canUndo()).toBe(false);
        expect(host.getState()?.hadUndoHistory).toBe(false);
        expect(nameIn(host.text, OWN)).toBe("Pack order");
    });

    it("undoes an own edit once on the canvas and writes the result as a normal edit", async () => {
        const { host } = await boot();
        const reachedWindow = historyKeysAtWindow();
        await renameOnCanvas(OWN, "Pack order");
        await renameOnCanvas(OWN, "Wrap order");
        await focusCanvasByClick();

        await pressWithControl("z");

        await vi.waitFor(() => expect(nameIn(host.text, OWN)).toBe("Pack order"), SYNC_WAIT);
        await untilSyncsSettle(webview!);
        expect(nameIn(host.text, OWN)).toBe("Pack order");
        expect(labelText(OWN)).toBe("Pack order");
        expect(host.syncs.map((sync) => sync.outcome)).toEqual([
            "accepted",
            "accepted",
            "accepted",
        ]);
        expect(reachedWindow).toEqual([]);
    });

    it("takes back nothing after a peer's change of the element the step holds, and says once why", async () => {
        const { host } = await boot();
        const reachedWindow = historyKeysAtWindow();
        await renameOnCanvas(OWN, "Pack order");
        await peerRenames(webview!, OWN, "Verify order");
        const syncsBefore = host.syncs.length;
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");

        await vi.waitFor(() => expect(hints.count).toBe(1));
        expect(hints.text()).toBe(OUTSIDE_CHANGE_HINT);
        await pressWithControl("z");
        await pressWithControl("y");
        await untilSyncsSettle(webview!);
        expect(hints.count).toBe(1);
        expect(host.syncs).toHaveLength(syncsBefore);
        expect(nameIn(host.text, OWN)).toBe("Verify order");
        expect(reachedWindow).toEqual([]);
        expect(webview!.unhandledPageErrors()).toEqual([]);
    });

    it("undoes its own step after a peer's change of another element, keeps the peer's, and says nothing", async () => {
        const { host } = await boot();
        await renameOnCanvas(OWN, "Pack order");
        await peerRenames(webview!, PEER, "Verify order");
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");

        await vi.waitFor(() => expect(nameIn(host.text, OWN)).toBe("Ship order"), SYNC_WAIT);
        await untilSyncsSettle(webview!);
        expect(nameIn(host.text, PEER)).toBe("Verify order");
        expect(labelText(PEER)).toBe("Verify order");
        expect(host.syncs.at(-1)?.outcome).toBe("accepted");
        expect(hints.count).toBe(0);
        expect(webview!.unhandledPageErrors()).toEqual([]);
    });

    it("says it again for redo after the next outside change", async () => {
        await boot();
        await renameOnCanvas(OWN, "Pack order");
        await peerDocuments("Checked by hand");
        const hints = hintsShown();
        await focusCanvasByClick();
        await pressWithControl("z");
        await vi.waitFor(() => expect(hints.count).toBe(1));

        await renameOnCanvas(OWN, "Wrap order");
        await peerDocuments("Checked twice");
        await focusCanvasByClick();
        await pressWithControl("y");

        await vi.waitFor(() => expect(hints.count).toBe(2));
    });

    it("says nothing when the page re-imports its own text for a language change", async () => {
        const { host } = await boot();
        await renameOnCanvas(OWN, "Pack order");
        const hints = hintsShown();

        host.changeLanguage("de");
        await vi.waitFor(() => expect(commandStack().canUndo()).toBe(false));
        await focusCanvasByClick();
        await pressWithControl("z");
        await settle();

        expect(hints.count).toBe(0);
    });

    // A page kept hidden is paid both at once when shown, in the order the host owes them.
    it("says why after an outside change and then a language change arrive together", async () => {
        const { host } = await boot();
        await renameOnCanvas(OWN, "Pack order");
        const imports = importsDone();
        const hints = hintsShown();

        host.peerWrite(
            toggleCompensation(
                setDocumentation(renameElement(host.text, PEER, "Verify order"), PEER, "Checked"),
                PEER,
            ),
        );
        host.changeLanguage("de");
        await vi.waitFor(() => expect(imports.count).toBe(2), SYNC_WAIT);
        await settle();
        await focusCanvasByClick();
        await pressWithControl("z");

        await vi.waitFor(() => expect(hints.count).toBe(1));
        expect(labelText(PEER)).toBe("Verify order");
    });

    it("takes a step the host asks for, as for a key on the editor's tab", async () => {
        const { host } = await boot();
        await renameOnCanvas(OWN, "Pack order");

        host.takeHistoryStep("undo");

        await vi.waitFor(() => expect(nameIn(host.text, OWN)).toBe("Ship order"), SYNC_WAIT);
        host.takeHistoryStep("redo");
        await vi.waitFor(() => expect(nameIn(host.text, OWN)).toBe("Pack order"), SYNC_WAIT);
    });

    /** Puts the caret into the selected element's name field, opening its group first. */
    async function clickNameField(): Promise<void> {
        const field = requireElement<HTMLInputElement | HTMLTextAreaElement>(
            "#js-properties-panel-mount #bio-properties-panel-name",
        );
        const groupHeader = field
            .closest(".bio-properties-panel-group")
            ?.querySelector(".bio-properties-panel-group-header");
        if (groupHeader && !groupHeader.classList.contains("open")) {
            await userEvent.click(groupHeader);
        }
        await userEvent.click(field);
    }

    it("undoes the diagram from a properties panel field, and says why after a peer's change", async () => {
        const { host } = await boot();
        const reachedWindow = historyKeysAtWindow();
        await renameOnCanvas(OWN, "Pack order");
        await selectElement(OWN);
        await clickNameField();

        await pressWithControl("z");

        await vi.waitFor(() => expect(nameIn(host.text, OWN)).toBe("Ship order"), SYNC_WAIT);
        await peerDocuments("Checked by hand");
        const hints = hintsShown();
        await clickNameField();
        await pressWithControl("z");
        await vi.waitFor(() => expect(hints.count).toBe(1));
        // The panel's own key handler stops the chord, guard or not.
        expect(reachedWindow).toEqual([]);
    });

    it("runs the browser's text undo in a field outside the panel", async () => {
        await boot();
        const reachedWindow = historyKeysAtWindow();
        const field = document.body.appendChild(document.createElement("input"));
        await userEvent.click(field);
        await userEvent.keyboard("abc");

        await pressWithControl("z");

        expect(field.value).toBe("");
        expect(reachedWindow).toEqual([]);
        field.remove();
    });

    it("tells a page its host rebuilt why the history of the page before is gone", async () => {
        await boot({ webviewState: { hadUndoHistory: true } });
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");

        await vi.waitFor(() => expect(hints.count).toBe(1));
        expect(hints.text()).toBe(undoHistoryResetText("pageRebuilt"));
        expect(webview!.host.getState()?.hadUndoHistory).toBe(false);
    });

    it("tells a page reopened after its editor closed with edits why its history is gone", async () => {
        const { host } = await boot({ reopenedWithoutHistory: true });
        const before = host.text;
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");
        await pressWithControl("z");

        await vi.waitFor(() => expect(hints.count).toBe(1));
        expect(hints.text()).toBe(undoHistoryResetText("pageRebuilt"));
        await settle();
        expect(hints.count).toBe(1);
        expect(host.text).toBe(before);
        expect(labelText(OWN)).toBe("Ship order");
    });

    it("says nothing on the first empty undo of a file opened for the first time", async () => {
        await boot();
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");
        await settle();

        expect(hints.count).toBe(0);
    });
});
