import { afterEach, describe, expect, it, vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { bootstrap } from "../composition/bootstrap";
import { applyLocalEdit, applyPeerEdit, isSkipped } from "./crossingOps";
import { mulberry32 } from "./crossingSchedule";
import { ImportLog } from "./importLog";
import { IMPORT_TIMEOUT_MS } from "./syncTiming";
import { WebviewUnderTest } from "./webviewUnderTest";

describe("the import log", () => {
    afterEach(() => {
        WebviewUnderTest.disposeLive();
    });

    it("counts undo steps, not the commands bpmn-js nests in one, and only those an outside change cleared", async () => {
        const { host, surface } = await WebviewUnderTest.boot(bootstrap, {
            xml: C7_ORDER_PROCESS_XML,
        });
        const imports = new ImportLog(surface, host);

        const append = applyLocalEdit(
            surface,
            { tag: "L1", actor: 0, kind: "append", target: "Task_CheckOrder", dy: -40 },
            mulberry32(1),
        );
        expect(isSkipped(append)).toBe(false);
        expect(imports.undoDepth).toBe(2);
        expect(imports.undoableFrom).toBe(0);
        await vi.waitFor(() => expect(host.text).toContain("[L1]"));

        const peer = applyPeerEdit(host.text, {
            tag: "P1_1",
            actor: 1,
            kind: "rename",
            target: "EndEvent_OrderShipped",
            dy: 0,
        });
        if (isSkipped(peer)) throw new Error(peer.skipped);
        const patched = imports.importOf(peer.text, IMPORT_TIMEOUT_MS);
        host.peerWrite(peer.text);
        await patched;

        // The rename of another element patched in keeps both steps.
        expect(imports.records.map((record) => [record.patched, record.undoDepth])).toEqual([
            [true, 0],
        ]);
        expect(imports.undoDepth).toBe(2);

        // An element appended to the one our append hangs on patches in, and drops that step.
        const appended = applyPeerEdit(host.text, {
            tag: "P1_2",
            actor: 1,
            kind: "append",
            target: "Task_CheckOrder",
            dy: 0,
        });
        if (isSkipped(appended)) throw new Error(appended.skipped);
        const patchedIn = imports.importOf(appended.text, IMPORT_TIMEOUT_MS);
        host.peerWrite(appended.text);
        await patchedIn;

        expect(imports.undoDepth).toBe(1);
        expect(imports.undoableFrom).toBe(0);

        // A message, which nothing on the canvas shows, takes the full import, which clears the rest.
        const message = host.text.replace(
            /(\s*)<bpmndi:BPMNDiagram /,
            '$1<bpmn:message id="Message_1" />$&',
        );
        expect(message).not.toBe(host.text);
        const imported = imports.importOf(message, IMPORT_TIMEOUT_MS);
        host.peerWrite(message);
        await imported;

        expect(imports.records.map((record) => [!!record.patched, record.undoDepth])).toEqual([
            [true, 0],
            [true, 1],
            [false, 1],
        ]);
        expect(imports.undoDepth).toBe(0);
        expect(imports.undoableFrom).toBe(3);
    });
});
