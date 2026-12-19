import { describe, expect, it } from "vitest";

import {
    holdsElement,
    inputParameterNameIn,
    nameIn,
    renameInputParameterIn,
} from "../../domain/bpmnTextFacts";
import { FIXTURE_PROFILES } from "../../domain/fixtureCatalog";
import { FakeChain, runOn } from "../testing/FakeChain";
import { PanelListItemTyping } from "./panelListItemTyping";

const { ours, peers } = FIXTURE_PROFILES.order.elements;

const withoutOurTask = (text: string) =>
    text.replace(new RegExp(`\\s*<bpmn:serviceTask id="${ours}"[\\s\\S]*?</bpmn:serviceTask>`), "");

/**
 * Our page as far as the scenario reads it: a focused field takes the keys.
 * `collapses`: each peer's change closes the list item, the first leaves the
 * focus on the body, the second on the canvas, where a Backspace deletes the
 * task. `commitsInSettle`: a typed value reaches the room only once the
 * scenario settles, after its wait for the room gave up.
 */
function listItemChain({
    collapses,
    commitsInSettle = false,
}: {
    readonly collapses: boolean;
    readonly commitsInSettle?: boolean;
}): FakeChain {
    const chain = new FakeChain();
    let value = "";
    let selectAll = false;
    let peerChanges = 0;
    let pending = false;
    const commitNow = () => chain.commitLocal(renameInputParameterIn(chain.room, ours, value));
    const commit = () => (commitsInSettle ? (pending = true) : commitNow());
    chain.logActivity = async () => {
        if (pending) commitNow();
        pending = false;
        return 0;
    };
    chain.onPress = (key) => {
        if (key === "Control+A") selectAll = true;
        if (key !== "Backspace") return;
        if (chain.listItem.focus === "field") {
            value = value.slice(0, -1);
            chain.panelValue = value;
            commit();
        } else if (chain.listItem.focus === "canvas") {
            chain.commitLocal(withoutOurTask(chain.room));
        }
    };
    chain.onType = (text) => {
        if (chain.listItem.focus === "field") {
            value = selectAll ? text : value + text;
            selectAll = false;
            commit();
        }
        chain.panelValue = value;
    };
    chain.onWrite = (text) => {
        if (nameIn(text, peers) !== nameIn(chain.room, peers)) {
            peerChanges += 1;
            if (collapses) {
                chain.listItem = {
                    listItemOpen: false,
                    focus: peerChanges >= 2 ? "canvas" : "body",
                };
            }
        }
        return text;
    };
    return chain;
}

describe("panel-list-item-typing", () => {
    it("finds nothing when the field keeps its list item open, the focus and every key", async () => {
        const chain = listItemChain({ collapses: false });
        const [verdict] = await runOn(chain, [
            { scenario: new PanelListItemTyping({ commitWaitMs: 50 }), tries: 1 },
        ]);
        expect(verdict).toMatchObject({
            harnessError: null,
            local: "kept",
            peer: "kept",
            peerShown: "shown",
            findings: [],
        });
        expect(inputParameterNameIn(chain.room, ours)).toBe("carrier0Z");
        expect(nameIn(chain.room, peers)).toBe("List peer 0 again");
    });

    it("tells a collapsed list item, keys that went nowhere and a Backspace that deleted the task", async () => {
        const chain = listItemChain({ collapses: true });
        const [verdict] = await runOn(chain, [
            { scenario: new PanelListItemTyping({ commitWaitMs: 50 }), tries: 1 },
        ]);
        expect(verdict).toMatchObject({ harnessError: null, local: "lostSilently", peer: "kept" });
        expect(verdict?.findings).toEqual([
            "list item: collapsed after the peer's change",
            "list item: the field lost the focus to the body after the peer's change",
            "list item: the later keys did not reach the room as typed",
            "list item: collapsed after the second peer's change",
            "list item: the field lost the focus to the canvas after the second peer's change",
            "list item: Backspace deleted the task",
        ]);
        expect(holdsElement(chain.room, ours)).toBe(false);
    });

    it("brings the task back with its input parameter in the next try", async () => {
        const chain = listItemChain({ collapses: true });
        const verdicts = await runOn(chain, [
            { scenario: new PanelListItemTyping({ commitWaitMs: 50 }), tries: 2 },
        ]);
        expect(verdicts[1]).toMatchObject({ harnessError: null, local: "lostSilently" });
        expect(verdicts[1]?.findings).not.toContain(
            "list item: the first keys did not reach the room as typed",
        );
        expect(verdicts[1]?.findings).toContain("list item: Backspace deleted the task");
    });

    it("judges a value that reaches the room only during the settle as kept", async () => {
        const chain = listItemChain({ collapses: false, commitsInSettle: true });
        const [verdict] = await runOn(chain, [
            { scenario: new PanelListItemTyping({ commitWaitMs: 50 }), tries: 1 },
        ]);
        expect(verdict).toMatchObject({ harnessError: null, local: "kept", findings: [] });
    });

    it("tells which peer's change was not drawn", async () => {
        const chain = listItemChain({ collapses: false });
        chain.peerShownDelayMs = null;
        const [verdict] = await runOn(chain, [
            { scenario: new PanelListItemTyping({ commitWaitMs: 50 }), tries: 1 },
        ]);
        expect(verdict?.findings).toEqual([
            "the peer's change was not drawn while the list item field was typed",
            "the second peer's change was not drawn while the list item field was typed",
        ]);
    });
});
