import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
    DroppedInput,
    FocusedInputField,
    InputFieldReading,
    InputFieldWrite,
} from "@miragon/bpmn-modeler-types";

import { DEBOUNCE_INPUT } from "../domain/kernelNames";
import type { LocalInputLoss } from "../domain/localInputLoss";
import { PanelInputCarry } from "./panelInputCarry";
import { FIELD_POLL_MS, FIELD_POLL_TICKS } from "./panelInputRestore";
import { PendingPanelInput } from "./pendingPanelInput";

const TYPED: DroppedInput = {
    args: ["Dispatch order"],
    origin: { elementId: "Task_ShipOrder", fieldId: "name", startText: "Ship order" },
    text: "Dispatch order",
};

const FOCUSED: FocusedInputField = {
    elementId: "Task_ShipOrder",
    fieldId: "name",
    text: "Dispatch order",
    selection: { start: 8, end: 8 },
    inPopup: false,
};

/** A panel's debounce slot that records what the kernel asks of it. */
class FakePanel {
    dropped: DroppedInput[] = [TYPED];

    focused: FocusedInputField | undefined = FOCUSED;

    reading: InputFieldReading = { kind: "found", text: "Ship order" };

    pending = false;

    popupOpens = true;

    writable = true;

    readonly writes: InputFieldWrite[] = [];

    readonly calls: string[] = [];

    readonly flushes: string[] = [];

    hasPending = () => this.pending;

    flush = () => {
        this.flushes.push(this.pending ? "applied" : "nothing");
        this.pending = false;
    };

    cancel = () => {
        const dropped = this.dropped;
        this.dropped = [];
        return dropped;
    };

    focusedField = () => this.focused;

    readField = () => {
        this.calls.push("readField");
        return this.reading;
    };

    openPopup = async () => {
        this.calls.push("openPopup");
        return this.popupOpens;
    };

    writeField = (_target: unknown, write: InputFieldWrite) => {
        this.calls.push("writeField");
        if (this.writable) {
            this.writes.push(write);
            this.pending = write.text !== undefined;
        }
        return this.writable;
    };
}

function surfaceWith(panel: object | undefined, elementIds = ["Task_ShipOrder"]) {
    const services: Record<string, unknown> = {
        [DEBOUNCE_INPUT]: panel,
        elementRegistry: { get: (id: string) => (elementIds.includes(id) ? { id } : undefined) },
    };
    const live = { liveService: <S>(name: string) => services[name] as S | undefined };
    const pending = new PendingPanelInput(live);
    return { services, pending, carry: new PanelInputCarry(pending, live) };
}

async function settled(
    losses: readonly LocalInputLoss[] | Promise<readonly LocalInputLoss[]> | undefined,
): Promise<readonly LocalInputLoss[] | undefined> {
    const done = Promise.resolve(losses);
    await vi.advanceTimersByTimeAsync(FIELD_POLL_MS * (FIELD_POLL_TICKS + 2));
    return done;
}

function lost(reason: string, text = "Dispatch order") {
    return { kind: "panelInput", elementId: "Task_ShipOrder", field: "name", text, reason };
}

describe("PanelInputCarry", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("drops the input of fields without the focus and names each value, its element and its field", () => {
        const panel = new FakePanel();
        panel.focused = undefined;
        panel.dropped = [
            TYPED,
            {
                args: [{ value: "5" }],
                origin: { elementId: "Task_1", fieldId: "priority" },
                text: "5",
            },
            { args: [{ unread: true }], origin: undefined, text: "Check" },
        ];
        const { carry } = surfaceWith(panel);

        expect(carry.capture().resume?.("imported")).toEqual([
            lost("imported"),
            {
                kind: "panelInput",
                elementId: "Task_1",
                field: "priority",
                text: "5",
                reason: "imported",
            },
            {
                kind: "panelInput",
                elementId: undefined,
                field: undefined,
                text: "Check",
                reason: "imported",
            },
        ]);
    });

    it("holds nothing when no input waits and no field has the focus", () => {
        const panel = new FakePanel();
        panel.dropped = [];
        panel.focused = undefined;

        expect(surfaceWith(panel).carry.capture()).toEqual({});
    });

    it("puts the focused field's input back once the panel drew it, and reports nothing", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry } = surfaceWith(panel);
        const resumed = carry.capture().resume?.("imported");
        await vi.advanceTimersByTimeAsync(FIELD_POLL_MS * 2);
        expect(panel.writes).toEqual([]);

        panel.reading = { kind: "found", text: "Ship order" };

        expect(await settled(resumed)).toEqual([]);
        expect(panel.writes).toEqual([
            { text: "Dispatch order", selection: { start: 8, end: 8 }, inPopup: false },
        ]);
    });

    it("puts back only the last call of the focused field and reports the other fields", async () => {
        const panel = new FakePanel();
        panel.dropped = [
            { ...TYPED, text: "Dispatch" },
            {
                args: ["x"],
                origin: { elementId: "Task_ShipOrder", fieldId: "documentation" },
                text: "x",
            },
            TYPED,
        ];
        const { carry } = surfaceWith(panel);

        const losses = await settled(carry.capture().resume?.("imported"));

        expect(losses).toEqual([
            {
                kind: "panelInput",
                elementId: "Task_ShipOrder",
                field: "documentation",
                text: "x",
                reason: "imported",
            },
        ]);
        expect(panel.writes).toHaveLength(1);
    });

    it("lets the peer win on the same field: reports the drop and writes nothing", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "found", text: "Send order" };
        const { carry } = surfaceWith(panel);

        expect(await settled(carry.capture().resume?.("imported"))).toEqual([lost("changed")]);
        expect(panel.calls).not.toContain("writeField");
    });

    it("reports a field the re-imported element no longer shows as changed", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "absent" };
        const { carry } = surfaceWith(panel);

        expect(await settled(carry.capture().resume?.("imported"))).toEqual([lost("changed")]);
    });

    it("reports a removed element as gone without asking the panel", async () => {
        const panel = new FakePanel();
        const { carry } = surfaceWith(panel, []);

        expect(await settled(carry.capture().resume?.("imported"))).toEqual([lost("gone")]);
        expect(panel.calls).toEqual([]);
    });

    it("reports the input as lost to the failed re-import and touches no field", async () => {
        const panel = new FakePanel();
        const { carry } = surfaceWith(panel);

        expect(carry.capture().resume?.("failed")).toEqual([lost("failed")]);
        expect(panel.calls).toEqual([]);
    });

    it("drops input as before when the slot cannot put it back", () => {
        const { carry } = surfaceWith({
            hasPending: () => false,
            flush: () => {},
            cancel: () => [TYPED],
        });

        expect(carry.capture().resume?.("imported")).toEqual([lost("imported")]);
    });

    it("drops the input when the panel never draws the field", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry } = surfaceWith(panel);

        expect(await settled(carry.capture().resume?.("imported"))).toEqual([lost("imported")]);
        expect(panel.calls.filter((call) => call === "readField")).toHaveLength(
            FIELD_POLL_TICKS + 1,
        );
    });

    it.each([
        {
            moved: "clicked or moved the focus",
            act: (panel: FakePanel) => (panel.reading = { kind: "moved" }),
        },
        { moved: "typed new input", act: (panel: FakePanel) => (panel.pending = true) },
    ])("writes nothing over a user who $moved meanwhile", async ({ act }) => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry } = surfaceWith(panel);
        const resumed = carry.capture().resume?.("imported");
        act(panel);
        panel.reading =
            panel.reading.kind === "waiting"
                ? { kind: "found", text: "Ship order" }
                : panel.reading;

        expect(await settled(resumed)).toEqual([lost("imported")]);
        expect(panel.writes).toEqual([]);
    });

    it("writes nothing while a label editor is open", async () => {
        const panel = new FakePanel();
        const { carry, services } = surfaceWith(panel);
        services.directEditing = { isActive: () => true };

        expect(await settled(carry.capture().resume?.("imported"))).toEqual([lost("imported")]);
    });

    it("reports the input when the field refuses the write", async () => {
        const panel = new FakePanel();
        panel.writable = false;
        const { carry } = surfaceWith(panel);

        expect(await settled(carry.capture().resume?.("imported"))).toEqual([lost("imported")]);
    });

    it("reopens the pop-up the input was typed into and writes there", async () => {
        const panel = new FakePanel();
        panel.focused = { ...FOCUSED, inPopup: true };
        const { carry } = surfaceWith(panel);

        expect(await settled(carry.capture().resume?.("imported"))).toEqual([]);
        expect(panel.calls).toEqual(["readField", "openPopup", "writeField"]);
        expect(panel.writes).toMatchObject([{ inPopup: true }]);
    });

    it("writes into the field when the pop-up does not open", async () => {
        const panel = new FakePanel();
        panel.focused = { ...FOCUSED, inPopup: true };
        panel.popupOpens = false;
        const { carry } = surfaceWith(panel);

        await settled(carry.capture().resume?.("imported"));

        expect(panel.writes).toMatchObject([{ text: "Dispatch order", inPopup: false }]);
    });

    it("gives a focused field with nothing waiting its focus and caret back", async () => {
        const panel = new FakePanel();
        panel.dropped = [];
        panel.focused = { ...FOCUSED, text: "Ship order", selection: { start: 2, end: 4 } };
        const { carry } = surfaceWith(panel);

        expect(await settled(carry.capture().resume?.("imported"))).toEqual([]);
        expect(panel.writes).toEqual([
            { text: undefined, selection: { start: 2, end: 4 }, inPopup: false },
        ]);
    });

    it("counts input on its way back as pending, and a flush puts it back at once and applies it", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry, pending } = surfaceWith(panel);
        const resumed = carry.capture().resume?.("imported");
        expect(pending.hasPending()).toBe(true);
        panel.reading = { kind: "found", text: "Ship order" };

        pending.flush();

        expect(panel.writes).toEqual([
            { text: "Dispatch order", selection: { start: 8, end: 8 }, inPopup: false },
        ]);
        expect(panel.flushes).toEqual(["applied"]);
        expect(pending.hasPending()).toBe(false);
        expect(await settled(resumed)).toEqual([]);
    });

    it("waits while the panel hides the field in a closed list item, and writes once it shows it", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "hidden", text: "Ship order" };
        const { carry } = surfaceWith(panel);
        const resumed = carry.capture().resume?.("imported");
        await vi.advanceTimersByTimeAsync(FIELD_POLL_MS * 2);
        expect(panel.writes).toEqual([]);

        panel.reading = { kind: "found", text: "Ship order" };

        expect(await settled(resumed)).toEqual([]);
        expect(panel.writes).toEqual([
            { text: "Dispatch order", selection: { start: 8, end: 8 }, inPopup: false },
        ]);
    });

    it.each([
        {
            when: "a flush comes",
            end: async (pending: PendingPanelInput) => pending.flush(),
        },
        {
            when: "the wait ends",
            end: async () => vi.advanceTimersByTimeAsync(FIELD_POLL_MS * (FIELD_POLL_TICKS + 2)),
        },
    ])(
        "writes into a field the panel still hides when $when, so the input is not lost",
        async ({ end }) => {
            const panel = new FakePanel();
            panel.reading = { kind: "hidden", text: "Ship order" };
            const { carry, pending } = surfaceWith(panel);
            const resumed = carry.capture().resume?.("imported");

            await end(pending);

            expect(await settled(resumed)).toEqual([]);
            expect(panel.writes).toEqual([
                { text: "Dispatch order", selection: { start: 8, end: 8 }, inPopup: false },
            ]);
        },
    );

    it("writes into the field, not the pop-up, when a flush comes first", async () => {
        const panel = new FakePanel();
        panel.focused = { ...FOCUSED, inPopup: true };
        panel.reading = { kind: "waiting" };
        const { carry, pending } = surfaceWith(panel);
        void carry.capture().resume?.("imported");
        panel.reading = { kind: "found", text: "Ship order" };

        pending.flush();

        expect(panel.writes).toMatchObject([{ inPopup: false }]);
    });

    it("reports the input a flush finds no drawn field for, never silently", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry, pending } = surfaceWith(panel);
        const resumed = carry.capture().resume?.("imported");

        pending.flush();

        expect(await settled(resumed)).toEqual([lost("imported")]);
        expect(panel.writes).toEqual([]);
    });

    it("hands a waiting restore to the next import's capture, so only it writes, once", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry } = surfaceWith(panel);
        const first = carry.capture().resume?.("imported");
        panel.focused = undefined;

        const second = carry.capture();
        panel.reading = { kind: "found", text: "Ship order" };

        expect(await settled(first)).toEqual([]);
        expect(await settled(second.resume?.("imported"))).toEqual([]);
        expect(panel.writes).toHaveLength(1);
    });

    it("writes and reports nothing when a document load replaces the document while a restore waits", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry } = surfaceWith(panel);
        const first = carry.capture().resume?.("imported");
        panel.focused = undefined;

        carry.capture();
        panel.reading = { kind: "found", text: "Ship order" };

        expect(await settled(first)).toEqual([]);
        expect(panel.writes).toEqual([]);
    });

    it("reports the input of a waiting restore once as failed when the next re-import fails", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry } = surfaceWith(panel);
        const first = carry.capture().resume?.("imported");
        panel.focused = undefined;

        const second = carry.capture().resume?.("failed");

        expect(await settled(first)).toEqual([]);
        expect(second).toEqual([lost("failed")]);
    });

    it("reports the waiting input of a field the user left for another before the next import", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry } = surfaceWith(panel);
        void carry.capture().resume?.("imported");
        panel.focused = { ...FOCUSED, fieldId: "documentation", text: "Docs" };

        const losses = await settled(carry.capture().resume?.("imported"));

        expect(losses).toEqual([lost("imported")]);
    });

    describe("a slot that throws after the import", () => {
        const failure = new Error("panel read failed");

        function rejectionOf(resumed: unknown): Promise<unknown> {
            return Promise.resolve(resumed).then(
                () => "resolved",
                (error: unknown) => error,
            );
        }

        it("rejects the resume with the error and holds back no pending input", async () => {
            const panel = new FakePanel();
            panel.reading = { kind: "waiting" };
            const { carry, pending } = surfaceWith(panel);
            const rejection = rejectionOf(carry.capture().resume?.("imported"));
            panel.readField = () => {
                throw failure;
            };

            await vi.advanceTimersByTimeAsync(FIELD_POLL_MS * 2);

            expect(await rejection).toBe(failure);
            expect(pending.hasPending()).toBe(false);
        });

        it("still flushes the slot when the put-back a flush starts throws", async () => {
            const panel = new FakePanel();
            panel.reading = { kind: "waiting" };
            const { carry, pending } = surfaceWith(panel);
            const rejection = rejectionOf(carry.capture().resume?.("imported"));
            panel.reading = { kind: "found", text: "Ship order" };
            panel.writeField = () => {
                throw failure;
            };

            expect(() => pending.flush()).not.toThrow();

            expect(panel.flushes).toEqual(["nothing"]);
            expect(await rejection).toBe(failure);
            expect(pending.hasPending()).toBe(false);
        });

        it("rejects the resume when reopening the pop-up fails", async () => {
            const panel = new FakePanel();
            panel.focused = { ...FOCUSED, inPopup: true };
            panel.openPopup = () => Promise.reject(failure);
            const { carry, pending } = surfaceWith(panel);

            const rejection = rejectionOf(carry.capture().resume?.("imported"));

            expect(await rejection).toBe(failure);
            expect(pending.hasPending()).toBe(false);
        });
    });

    it("writes nothing after the surface was destroyed", async () => {
        const panel = new FakePanel();
        panel.reading = { kind: "waiting" };
        const { carry, services, pending } = surfaceWith(panel);
        const resumed = carry.capture().resume?.("imported");

        services[DEBOUNCE_INPUT] = undefined;

        expect(await settled(resumed)).toEqual([]);
        expect(panel.writes).toEqual([]);
        expect(pending.hasPending()).toBe(false);
    });
});
