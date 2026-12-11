import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { renameIn, shapeBoundsIn } from "../domain/bpmnTextFacts";
import type { LogLine } from "../domain/logLines";
import type { TryVerdict } from "../domain/tryClassification";
import type { CanvasGestures } from "../port/CanvasGestures";
import type { ChainObserver, RecorderEvents } from "../port/ChainObserver";
import type { ChainPeer } from "../port/ChainPeer";
import type { Scenario, TryContext, TryOutcome } from "./Scenario";
import { FOLLOW_UP_ELEMENT, ScenarioRunner, type ScenarioRun } from "./ScenarioRunner";

const FIXTURE = readFileSync(new URL("../fixtures/processes/order.bpmn", import.meta.url), "utf8");

function moved(text: string, elementId: string, dx: number, dy: number): string {
    const bounds = shapeBoundsIn(text, elementId);
    if (!bounds) throw new Error(`no bounds of ${elementId}`);
    return text.replace(
        new RegExp(`(bpmnElement="${elementId}"[^>]*>\\s*<dc:Bounds )x="[^"]+" y="[^"]+"`),
        `$1x="${bounds.x + dx}" y="${bounds.y + dy}"`,
    );
}

/** VS Code, designIQ and our editor as one in-memory chain: a write reaches the room and the document. */
class FakeChain implements ChainPeer, CanvasGestures, ChainObserver {
    room = FIXTURE;
    document: { text: string; isDirty: boolean } | null = null;
    wedged = false;
    tabLeftDirty = false;
    opened = 0;
    rendererLines: LogLine[] = [];
    private changedAt = 0;

    // ChainPeer
    text(): string {
        return this.room;
    }
    write(text: string): number {
        this.room = text;
        if (this.document) this.document = { text, isDirty: false };
        this.changedAt = Date.now();
        return this.changedAt;
    }
    lastChangeAt(): number {
        return this.changedAt;
    }

    // CanvasGestures
    async closeEditors(): Promise<void> {
        this.document = null;
    }
    async openModel(): Promise<void> {
        this.opened += 1;
        this.tabLeftDirty = false;
        this.document = { text: this.room, isDirty: false };
    }
    async pressOn(): Promise<void> {
        return undefined;
    }
    async moveBy(): Promise<void> {
        return undefined;
    }
    async release(): Promise<void> {
        return undefined;
    }
    async drag(elementId: string, dx: number, dy: number): Promise<{ made: boolean }> {
        if (!this.wedged) this.write(moved(this.room, elementId, dx, dy));
        return { made: true };
    }
    async clickElement(): Promise<void> {
        return undefined;
    }
    async doubleClickElement(): Promise<void> {
        return undefined;
    }
    async clickEmptyCanvas(): Promise<void> {
        return undefined;
    }
    async focusPanelName(): Promise<void> {
        return undefined;
    }
    async type(): Promise<void> {
        return undefined;
    }
    async press(): Promise<void> {
        return undefined;
    }

    // ChainObserver
    now(): number {
        return Date.now();
    }
    async clearNotifications(): Promise<void> {
        return undefined;
    }
    async documentState() {
        return this.document;
    }
    async tabDirty(): Promise<boolean> {
        return this.tabLeftDirty;
    }
    async canvas() {
        return { shapes: this.document ? 7 : 0, containerArea: 100, overlays: [] };
    }
    async labelOnCanvas(): Promise<string | null> {
        return null;
    }
    async labelEditor() {
        return { open: false, text: null };
    }
    async dragUnderWay(): Promise<boolean> {
        return true;
    }
    async panelNameValue(): Promise<string | null> {
        return null;
    }
    async readOnlyBanner(): Promise<string | null> {
        return null;
    }
    async takeRecorderEvents(): Promise<RecorderEvents> {
        return { changes: [], saves: 0 };
    }
    async notices() {
        return [];
    }
    async ourLog(): Promise<LogLine[]> {
        return [];
    }
    async rendererLog(from: number, to: number): Promise<LogLine[]> {
        return this.rendererLines.filter(({ at }) => at >= from && at <= to);
    }
    async pageErrors(): Promise<string[]> {
        return [];
    }
    async logActivity(): Promise<number> {
        return 0;
    }
}

function scenario(
    act: (context: TryContext) => Promise<TryOutcome>,
    freshEditorPerTry = false,
): Scenario {
    return { name: "race-band", freshEditorPerTry, act };
}

async function runOn(chain: FakeChain, runs: ScenarioRun[]): Promise<TryVerdict[]> {
    const runner = new ScenarioRunner(
        { peer: chain, gestures: chain, observer: chain },
        {
            fixtureText: FIXTURE,
            settleQuietMs: 0,
            pollMs: 0,
            followUpWaitMs: 20,
            onTry: async () => undefined,
            log: () => undefined,
        },
    );
    return runner.run(runs);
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
        expect(verdicts[0].findings).toEqual([]);
        expect(verdicts[1].findings).toEqual([
            "start recovered: the previous try left the chain unclean",
        ]);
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
            { scenario: race, tries: 1, untilBandHits: 2, maxTries: 10 },
        ]);
        expect(verdicts.map(({ band }) => band)).toEqual(["miss", "hit", "miss", "hit"]);

        tryIndex = 0;
        hitOn.clear();
        const capped = await runOn(new FakeChain(), [
            { scenario: race, tries: 1, untilBandHits: 2, maxTries: 3 },
        ]);
        expect(capped).toHaveLength(3);
    });
});
