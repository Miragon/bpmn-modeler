import { describe, expect, it } from "vitest";

import { renameIn, shapeBoundsIn } from "../domain/bpmnTextFacts";
import type { Scenario, TryContext, TryOutcome } from "./Scenario";
import { FIXTURE_PROFILES } from "../domain/fixtureCatalog";
import { FakeChain, FIXTURE, moved, runOn } from "./testing/FakeChain";

const FOLLOW_UP_ELEMENT = FIXTURE_PROFILES.order.elements.followUp;
const OUR_NOTICE = "Your last edit in order.bpmn could not be written to the file.";

function scenario(
    act: (context: TryContext) => Promise<TryOutcome>,
    freshEditorPerTry = false,
): Scenario {
    return { name: "race-band", freshEditorPerTry, act };
}

const peerRename =
    (name: string) =>
    async ({ peer }: TryContext): Promise<TryOutcome> => {
        peer.write(renameIn(peer.text(), "Task_CheckOrder", name));
        return { peer: { landed: (room) => room.includes(name) } };
    };

describe("ScenarioRunner", () => {
    it("starts each scenario on a fresh editor with the fixture in the room", async () => {
        const chain = new FakeChain();
        chain.room = renameIn(FIXTURE, "Task_ShipOrder", "Left over");
        const verdicts = await runOn(chain, [{ scenario: scenario(peerRename("A")), tries: 2 }]);
        expect(chain.opened).toBe(1);
        expect(verdicts.map(({ peer }) => peer)).toEqual(["kept", "kept"]);
        expect(chain.room).toContain('name="Ship order"');
    });

    it("never counts a harness error as a pass, and starts the next try fresh", async () => {
        const chain = new FakeChain();
        let calls = 0;
        const verdicts = await runOn(chain, [
            {
                scenario: scenario(async (context) => {
                    calls += 1;
                    if (calls === 1) throw new Error("no hit box for Task_ShipOrder");
                    return peerRename("B")(context);
                }),
                tries: 2,
            },
        ]);
        expect(verdicts[0]).toMatchObject({
            harnessError: expect.stringContaining("no hit box"),
            peer: "none",
        });
        expect(verdicts[1]).toMatchObject({ harnessError: null, peer: "kept" });
        expect(chain.opened).toBe(2);
    });

    it("recovers a start the previous try left unclean and says so", async () => {
        const chain = new FakeChain();
        const verdicts = await runOn(chain, [
            {
                scenario: scenario(async () => {
                    chain.tabLeftDirty = true;
                    return {};
                }),
                tries: 2,
            },
        ]);
        expect(verdicts[0].uncleanStart).toBeNull();
        expect(verdicts[1].uncleanStart).toEqual({ reason: "a dirty tab", leftDirty: true });
        expect(verdicts[1].findings).toEqual([]);
    });

    it("counts a save that fails after the follow-up drag in the try that dragged, the last one too", async () => {
        const chain = new FakeChain();
        const drag = chain.drag.bind(chain);
        chain.drag = async (elementId, dx, dy) => {
            const made = await drag(elementId, dx, dy);
            // Past the try's end on a millisecond clock.
            await new Promise((done) => setTimeout(done, 2));
            if (chain.document) chain.document = { ...chain.document, isDirty: true };
            chain.rendererLines.push({
                at: chain.now(),
                level: "error",
                text: "[text file model] handleSaveError(3) - exit - resulted in a save error: Error: Unable to write file 'designiq:/x/order.bpmn' (Error: File Modified Since)",
            });
            return made;
        };
        const verdicts = await runOn(chain, [{ scenario: scenario(async () => ({})), tries: 2 }]);
        expect(verdicts.map(({ afterFollowUp }) => afterFollowUp)).toEqual([
            { fileModifiedSince: 1, leftDirty: true },
            { fileModifiedSince: 1, leftDirty: true },
        ]);
        expect(verdicts[0].fileModifiedSince).toBe(0);
        expect(verdicts[1].uncleanStart).toEqual({
            reason: "a dirty document, its save failed with File Modified Since",
            leftDirty: true,
        });
    });

    it("converges a diverged document with one more peer write", async () => {
        const chain = new FakeChain();
        const verdicts = await runOn(chain, [
            {
                scenario: scenario(async () => {
                    if (chain.document)
                        chain.document = { text: `${chain.room}\n`, isDirty: false };
                    return {};
                }),
                tries: 2,
            },
        ]);
        expect(verdicts.map(({ diverged }) => diverged)).toEqual([true, true]);
        expect(chain.opened).toBe(1);
        expect(chain.room).toContain('name="Converge 1"');
    });

    it("infers a wedge when the follow-up drag never reaches the room", async () => {
        const chain = new FakeChain();
        const verdicts = await runOn(chain, [
            {
                scenario: scenario(async () => {
                    chain.wedged = true;
                    return {};
                }),
                tries: 1,
            },
        ]);
        expect(verdicts[0].wedged).toBe(true);
    });

    it("finds no wedge when the follow-up drag lands", async () => {
        const chain = new FakeChain();
        const before = shapeBoundsIn(chain.room, FOLLOW_UP_ELEMENT);
        const [verdict] = await runOn(chain, [{ scenario: scenario(async () => ({})), tries: 1 }]);
        expect(verdict.wedged).toBe(false);
        expect(shapeBoundsIn(chain.room, FOLLOW_UP_ELEMENT)).not.toEqual(before);
    });

    it("goes on past its tries until the race band was hit often enough, capped", async () => {
        const chain = new FakeChain();
        let tryIndex = 0;
        const hitOn = new Set([1, 3]);
        const pause = () => new Promise((done) => setTimeout(done, 5));
        const race = scenario(async () => {
            await pause();
            if (hitOn.has(tryIndex)) {
                chain.rendererLines.push({
                    at: Date.now(),
                    level: "warning",
                    text: "IGNORING workspace edit: Error: designiq:/x has changed in the meantime",
                });
            }
            tryIndex += 1;
            await pause();
            return { race: () => ({ fireDelayMs: 0, offsetMs: null }) };
        });
        const verdicts = await runOn(chain, [
            { scenario: race, tries: 1, untilBandHits: { hits: 2, maxTries: 10 } },
        ]);
        expect(verdicts.map(({ band }) => band)).toEqual(["miss", "hit", "miss", "hit"]);

        tryIndex = 0;
        hitOn.clear();
        const capped = await runOn(new FakeChain(), [
            { scenario: race, tries: 1, untilBandHits: { hits: 2, maxTries: 3 } },
        ]);
        expect(capped).toHaveLength(3);
    });

    it("keeps what it saw when the follow-up drag cannot be made, so a blank canvas counts", async () => {
        const chain = new FakeChain();
        const [verdict] = await runOn(chain, [
            {
                scenario: scenario(async () => {
                    chain.canvasShown = { shapes: 0, containerArea: 100, overlays: [] };
                    chain.onDrag = async (elementId) => {
                        throw new Error(`no hit box for ${elementId}`);
                    };
                    return {};
                }),
                tries: 1,
            },
        ]);
        expect(verdict).toMatchObject({
            harnessError: null,
            blankCanvas: true,
            followUpFailed: true,
            wedged: false,
        });
    });

    it.each([
        [
            "a log line",
            (chain: FakeChain) =>
                chain.ourLines.push({
                    at: Date.now(),
                    level: "warning",
                    text: "order.bpmn: an edit from the editor's sync was not written: the editor refused the write.",
                }),
        ],
        [
            "a notice",
            (chain: FakeChain) => chain.shownNotices.push({ at: Date.now(), text: OUR_NOTICE }),
        ],
    ])("judges the try's own edit without the follow-up drag's %s", async (_name, leaveTrace) => {
        const chain = new FakeChain();
        const [verdict] = await runOn(chain, [
            {
                scenario: scenario(async () => {
                    await new Promise((done) => setTimeout(done, 5));
                    chain.onDrag = async () => {
                        await new Promise((done) => setTimeout(done, 5));
                        leaveTrace(chain);
                        return { made: true };
                    };
                    return { local: { made: true, landed: () => false } };
                }),
                tries: 1,
            },
        ]);
        expect(verdict.local).toBe("lostSilently");
    });

    it("counts a try in which the peer lost its connection as a harness error", async () => {
        const chain = new FakeChain();
        const [verdict] = await runOn(chain, [
            {
                scenario: scenario(async (context) => {
                    chain.connectionLossCount += 1;
                    return peerRename("C")(context);
                }),
                tries: 1,
            },
        ]);
        expect(verdict.harnessError).toMatch(/peer lost its connection/);
    });

    it("recovers a start whose canvas collapsed to no area", async () => {
        const chain = new FakeChain();
        const verdicts = await runOn(chain, [
            {
                scenario: scenario(async () => {
                    if (chain.opened === 1) {
                        chain.canvasShown = { shapes: 7, containerArea: 0, overlays: [] };
                    }
                    return {};
                }),
                tries: 2,
            },
        ]);
        expect(verdicts[0].blankCanvas).toBe(true);
        expect(verdicts[1].uncleanStart).toEqual({ reason: "a blank canvas", leftDirty: false });
    });

    it("drags the follow-up element back toward its place in the fixture", async () => {
        const chain = new FakeChain();
        const home = shapeBoundsIn(FIXTURE, FOLLOW_UP_ELEMENT);
        await runOn(chain, [
            {
                scenario: scenario(async ({ peer }) => {
                    peer.write(moved(peer.text(), FOLLOW_UP_ELEMENT, 0, 60));
                    return {};
                }),
                tries: 1,
            },
        ]);
        expect(shapeBoundsIn(chain.room, FOLLOW_UP_ELEMENT)?.y).toBeLessThan((home?.y ?? 0) + 60);
    });
});
