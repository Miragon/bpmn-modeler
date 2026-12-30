import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import { NESTED_POOL_XML } from "../../__fixtures__/peerPatchXml";
import { outsideChangeBetween } from "./outsideChange";
import { type OwnEdits, withoutOwnEdits } from "./ownEdits";

type Edit = (xml: string) => string;

function replaced(xml: string, from: string | RegExp, to: string): string {
    const next = xml.replace(from, to);
    expect(next, String(from)).not.toBe(xml);
    return next;
}

const NAMES: Record<string, string> = { Task_1: "First", Task_2: "Second", Lane_B: "Lower" };

const rename =
    (id: string, name: string): Edit =>
    (xml) =>
        replaced(xml, `id="${id}" name="${NAMES[id]}"`, `id="${id}" name="${name}"`);

/** Takes an element, its drawing and every reference to it out of the text. */
const remove =
    (id: string): Edit =>
    (xml) =>
        [
            new RegExp(`<bpmn:(\\w+) id="${id}"[^>]*(?:/>|[^/]>[\\s\\S]*?</bpmn:\\1>)`),
            new RegExp(`<bpmndi:(\\w+) id="${id}_di"[\\s\\S]*?</bpmndi:\\1>`),
        ]
            .reduce((text, element) => replaced(text, element, ""), xml)
            .replace(new RegExp(`<bpmn:(\\w+)>${id}</bpmn:\\1>`, "g"), "");

/** Deletes a task as the canvas does, with its flows. */
const deleteTask: Edit = (xml) =>
    [remove("Flow_4"), remove("Flow_5"), remove("Task_2")].reduce((text, edit) => edit(text), xml);

const text = (...edits: Edit[]): string => edits.reduce((xml, edit) => edit(xml), NESTED_POOL_XML);

async function parsed(xml: string): Promise<ModdleElement> {
    const { rootElement } = await BpmnModdle().fromXML(xml);
    return rootElement as unknown as ModdleElement;
}

interface Reload {
    readonly canvas: string;
    readonly incoming: string;
    readonly own: readonly Record<keyof OwnEdits, string>[];
}

async function marked({ canvas, incoming, own }: Reload): Promise<string[]> {
    const next = await parsed(incoming);
    const ownEdits = await Promise.all(
        own.map(async ({ shown, expected }) => ({
            shown: await parsed(shown),
            expected: await parsed(expected),
        })),
    );
    const change = outsideChangeBetween(await parsed(canvas), next);
    const { created, changed, removed } = withoutOwnEdits(change, next, ownEdits);
    return [...created, ...changed, ...removed.map(({ id }) => id)].sort();
}

const COLOUR =
    ' xmlns:color="http://www.omg.org/spec/BPMN/non-normative/color/1.0" color:background-color="#ff0000"';

const BASE = text();
const mine = rename("Task_2", "Mine");
const theirs = rename("Task_1", "Theirs");
const colour: Edit = (xml) =>
    replaced(xml, 'bpmnElement="Task_2"', `bpmnElement="Task_2"${COLOUR}`);
const clearColour: Edit = (xml) => replaced(xml, COLOUR, "");

describe("withoutOwnEdits", () => {
    it.each<{ name: string; edit: Edit; base?: string }>([
        { name: "a rename", edit: mine },
        { name: "a set colour", edit: colour },
        { name: "a cleared colour", edit: clearColour, base: text(colour) },
        { name: "a deleted connection", edit: remove("Flow_5") },
        { name: "a deleted task with its flows", edit: deleteTask },
    ])(
        "leaves only the peer's element on both texts of a crossing with $name",
        async ({ edit, base = BASE }) => {
            const [sent, peer, merged] = [edit(base), theirs(base), theirs(edit(base))];

            const takenOff = { shown: sent, expected: base };
            expect(await marked({ canvas: sent, incoming: peer, own: [takenOff] })).toEqual([
                "Task_1",
            ]);

            const broughtBack = { shown: base, expected: sent };
            expect(await marked({ canvas: peer, incoming: merged, own: [broughtBack] })).toEqual(
                [],
            );
        },
    );

    it("leaves nothing on a text that brings back only the part of our edit the host kept", async () => {
        const own = [{ shown: BASE, expected: text(mine, rename("Task_1", "Mine too")) }];

        expect(await marked({ canvas: text(theirs), incoming: text(theirs, mine), own })).toEqual(
            [],
        );
    });

    it("keeps an element where the peer's change won over ours", async () => {
        const own = [{ shown: text(mine), expected: BASE }];
        const incoming = text(rename("Task_2", "Theirs"));

        expect(await marked({ canvas: text(mine), incoming, own })).toEqual(["Task_2"]);
    });

    it("keeps the colour a peer cleared on an element we renamed", async () => {
        const coloured = text(colour);
        const own = [{ shown: mine(coloured), expected: coloured }];

        expect(await marked({ canvas: mine(coloured), incoming: BASE, own })).toEqual(["Task_2"]);
    });

    it("keeps a peer's change that went back to the value our text has", async () => {
        const own = [{ shown: text(mine), expected: BASE }];

        expect(await marked({ canvas: text(theirs), incoming: BASE, own })).toEqual(["Task_1"]);
    });

    it("tells an edit the text brings back and one it takes off apart from the peer's", async () => {
        const canvas = text(theirs, rename("Lane_B", "Later"));
        const incoming = text(rename("Task_1", "Again"), mine);
        const broughtBack = { shown: BASE, expected: text(mine) };
        const takenOff = { shown: canvas, expected: text(theirs) };

        expect(await marked({ canvas, incoming, own: [broughtBack] })).toEqual([
            "Lane_B",
            "Task_1",
        ]);
        expect(await marked({ canvas, incoming, own: [takenOff] })).toEqual(["Task_1", "Task_2"]);
        expect(await marked({ canvas, incoming, own: [broughtBack, takenOff] })).toEqual([
            "Task_1",
        ]);
    });

    it("keeps an element we edited before and again after the peer's text was shown", async () => {
        const own = [{ shown: BASE, expected: text(mine) }];

        expect(
            await marked({
                canvas: text(theirs, colour),
                incoming: text(theirs, mine, colour),
                own,
            }),
        ).toEqual(["Task_2"]);
    });

    it("keeps an element a peer deleted while we renamed another", async () => {
        const own = [{ shown: text(theirs), expected: BASE }];
        const incoming = text(deleteTask);

        expect(await marked({ canvas: text(theirs), incoming, own })).toEqual(["Task_2"]);
    });

    it("changes nothing without texts of ours", async () => {
        const incoming = text(theirs, mine);

        expect(await marked({ canvas: BASE, incoming, own: [] })).toEqual(["Task_1", "Task_2"]);
    });
});
