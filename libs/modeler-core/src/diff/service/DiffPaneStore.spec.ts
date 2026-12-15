import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeDiffPaneHandle } from "../../testing";
import { DiffPaneStore } from "./DiffPaneStore";

const fakeHandle = (uri: string) => new FakeDiffPaneHandle(uri);

const LEFT = "git:/repo/diagram.bpmn?ref=HEAD";
const RIGHT = "file:///repo/diagram.bpmn";

describe("DiffPaneStore", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    // ─── compare-files registration & lookup ────────────────────────────────

    it("keeps two sessions of the same files apart, each with its own panes", () => {
        const store = new DiffPaneStore();
        const first = store.registerCompareFiles(LEFT, RIGHT);
        const firstPane = fakeHandle(RIGHT);
        first.attachPane(firstPane);
        const second = store.registerCompareFiles(LEFT, RIGHT);
        const secondPane = fakeHandle(RIGHT);

        const awaiting = store.awaitingPaneFor(RIGHT);
        second.attachPane(secondPane);

        expect(awaiting).toBe(second);
        expect(store.sessionOf(firstPane)).toBe(first);
        expect(store.sessionOf(secondPane)).toBe(second);
        expect(store.paneCountFor(RIGHT)).toBe(2);
    });

    it("registerCompareFiles indexes both URIs to the same session", () => {
        const store = new DiffPaneStore();
        const session = store.registerCompareFiles(LEFT, RIGHT);

        expect(store.findByUri(LEFT)).toBe(session);
        expect(store.findByUri(RIGHT)).toBe(session);
        expect(session.origin).toBe("compare-files");
    });

    it("pre-registers an SCM diff whose panes attach to the sides it was opened with", () => {
        const store = new DiffPaneStore();
        const master = "git:/repo/order.bpmn?ref=master";
        const renamed = "git:/repo/shipping.bpmn?ref=feature";

        const session = store.registerScm(master, renamed);

        expect(session.origin).toBe("scm");
        expect(store.awaitingPaneFor(master)).toBe(session);
        expect(session.sideFor(master)).toBe("before");
        expect(session.sideFor(renamed)).toBe("after");
    });

    it("sweeps a pre-registered SCM diff whose tab never opened", () => {
        const store = new DiffPaneStore();
        store.registerScm(LEFT, RIGHT);

        vi.advanceTimersByTime(30_000);

        expect(store.findByUri(LEFT)).toBeUndefined();
    });

    it("findByUri returns undefined for an unknown URI", () => {
        const store = new DiffPaneStore();
        expect(store.findByUri("file:///nothing.bpmn")).toBeUndefined();
    });

    // ─── paneCountFor ───────────────────────────────────────────────────────

    it("paneCountFor counts a pane once it is attached to the session", () => {
        const store = new DiffPaneStore();
        const session = store.registerCompareFiles(LEFT, RIGHT);

        expect(store.paneCountFor(LEFT)).toBe(0); // registered, not attached
        session.attachPane(fakeHandle(LEFT));
        expect(store.paneCountFor(LEFT)).toBe(1);
    });

    it("paneCountFor counts a pending SCM pane", () => {
        const store = new DiffPaneStore();
        store.addPendingScm("/repo/diagram.bpmn", fakeHandle(RIGHT));
        expect(store.paneCountFor(RIGHT)).toBe(1);
    });

    it("lists the URIs each diff's panes show so far, a pane waiting for its partner as a diff of its own", () => {
        const store = new DiffPaneStore();
        const compare = store.registerCompareFiles(LEFT, RIGHT);
        compare.attachPane(fakeHandle(LEFT));
        compare.attachPane(fakeHandle(RIGHT));
        store.registerCompareFiles(RIGHT, LEFT);
        store.addPendingScm("/repo/diagram.bpmn", fakeHandle(RIGHT));

        expect(store.paneUrisByDiff()).toEqual([[LEFT, RIGHT], [], [RIGHT]]);
    });

    // ─── pending SCM panes ────────────────────────────────────────────────────

    it("pairs a pending SCM pane only with one of another URI", () => {
        const store = new DiffPaneStore();
        const key = "/repo/diagram.bpmn";
        const firstGit = fakeHandle(LEFT);
        const secondGit = fakeHandle(LEFT);
        store.addPendingScm(key, firstGit);

        const twoGitSides = store.takePendingPartner(key, secondGit);
        store.addPendingScm(key, secondGit);
        const partner = store.takePendingPartner(key, fakeHandle(RIGHT));

        expect(twoGitSides).toBeUndefined();
        expect(partner).toBe(firstGit);
        expect(store.paneCountFor(LEFT)).toBe(1);
    });

    it("hands the newest compare session waiting for a pane, not an older one VS Code never opened", () => {
        const store = new DiffPaneStore();
        const shown = store.registerCompareFiles(LEFT, RIGHT);
        shown.attachPane(fakeHandle(LEFT));
        shown.attachPane(fakeHandle(RIGHT));
        store.registerCompareFiles(LEFT, RIGHT);
        const swapped = store.registerCompareFiles(RIGHT, LEFT);

        expect(store.awaitingPaneFor(LEFT)).toBe(swapped);
    });

    // ─── detach ───────────────────────────────────────────────────────────────

    it("drops a detached pending SCM pane without closing a session", () => {
        const store = new DiffPaneStore();
        const closed: unknown[] = [];
        store.onSessionClosed((session) => closed.push(session));
        const handle = fakeHandle(RIGHT);
        store.addPendingScm("/repo/diagram.bpmn", handle);

        store.detach(handle);

        expect(store.paneCountFor(RIGHT)).toBe(0);
        expect(store.takePendingPartner("/repo/diagram.bpmn", fakeHandle(LEFT))).toBeUndefined();
        expect(closed).toStrictEqual([]);
    });

    it("keeps a session open while one of its panes is still attached", () => {
        const store = new DiffPaneStore();
        const closed: unknown[] = [];
        store.onSessionClosed((session) => closed.push(session));
        const session = store.registerCompareFiles(LEFT, RIGHT);
        const left = fakeHandle(LEFT);
        const right = fakeHandle(RIGHT);
        session.attachPane(left);
        session.attachPane(right);

        store.detach(left);

        expect(store.sessionOf(right)).toBe(session);
        expect(store.awaitingPaneFor(LEFT)).toBe(session);
        expect(closed).toStrictEqual([]);
    });

    it("closes a session once its last pane is detached and tells every listener", () => {
        const store = new DiffPaneStore();
        const closed: unknown[] = [];
        store.onSessionClosed((session) => closed.push(["first", session]));
        store.onSessionClosed((session) => closed.push(["second", session]));
        const session = store.registerCompareFiles(LEFT, RIGHT);
        const left = fakeHandle(LEFT);
        const right = fakeHandle(RIGHT);
        session.attachPane(left);
        session.attachPane(right);

        store.detach(left);
        store.detach(right);

        expect(store.findByUri(LEFT)).toBeUndefined();
        expect(store.findByUri(RIGHT)).toBeUndefined();
        expect(closed).toStrictEqual([
            ["first", session],
            ["second", session],
        ]);
    });

    it("changes nothing when a pane it never held is detached", () => {
        const store = new DiffPaneStore();
        const closed: unknown[] = [];
        store.onSessionClosed((session) => closed.push(session));
        const session = store.registerCompareFiles(LEFT, RIGHT);
        const pane = fakeHandle(LEFT);
        session.attachPane(pane);

        store.detach(fakeHandle(LEFT));

        expect(store.sessionOf(pane)).toBe(session);
        expect(closed).toStrictEqual([]);
    });

    it("tells a listener nothing once its subscription is disposed", () => {
        const store = new DiffPaneStore();
        const closed: unknown[] = [];
        store.onSessionClosed((session) => closed.push(session)).dispose();
        const session = store.registerCompareFiles(LEFT, RIGHT);
        const pane = fakeHandle(LEFT);
        session.attachPane(pane);

        store.detach(pane);

        expect(closed).toStrictEqual([]);
    });

    it("a closed session's TTL never sweeps the same pair opened again", () => {
        const store = new DiffPaneStore();
        const closedPane = fakeHandle(LEFT);
        store.registerCompareFiles(LEFT, RIGHT).attachPane(closedPane);
        store.detach(closedPane);
        vi.advanceTimersByTime(10_000);

        const reopened = store.registerCompareFiles(LEFT, RIGHT);
        reopened.attachPane(fakeHandle(LEFT));
        store.cancelTtl(reopened);
        vi.advanceTimersByTime(20_000);

        expect(store.findByUri(LEFT)).toBe(reopened);
        expect(store.findByUri(RIGHT)).toBe(reopened);
    });

    // ─── TTL sweeping ────────────────────────────────────────────────────────

    it("sweeps an orphaned compare-files session after the TTL elapses", () => {
        const store = new DiffPaneStore();
        store.registerCompareFiles(LEFT, RIGHT);

        vi.advanceTimersByTime(30_000);

        expect(store.findByUri(LEFT)).toBeUndefined();
        expect(store.findByUri(RIGHT)).toBeUndefined();
    });

    it("cancelTtl keeps a session alive past the TTL once a pane attaches", () => {
        const store = new DiffPaneStore();
        const session = store.registerCompareFiles(LEFT, RIGHT);

        session.attachPane(fakeHandle(LEFT));
        store.cancelTtl(session);
        vi.advanceTimersByTime(30_000);

        expect(store.findByUri(LEFT)).toBe(session);
    });

    it("the TTL sweep leaves a session that gained a pane untouched", () => {
        const store = new DiffPaneStore();
        const session = store.registerCompareFiles(LEFT, RIGHT);

        // A pane attaches but the timer is (deliberately) not cancelled — the
        // emptiness guard must still spare the session when the sweep fires.
        session.attachPane(fakeHandle(LEFT));
        vi.advanceTimersByTime(30_000);

        expect(store.findByUri(LEFT)).toBe(session);
    });

    it("dispose clears armed TTL timers so they never fire", () => {
        const store = new DiffPaneStore();
        const session = store.registerCompareFiles(LEFT, RIGHT);

        store.dispose();
        vi.advanceTimersByTime(30_000);

        // The session is still indexed because the sweep never ran.
        expect(store.findByUri(LEFT)).toBe(session);
    });

    // ─── merge sessions ─────────────────────────────────────────────────────

    const CURRENT = "bpmn-merge:/repo/diagram.current.bpmn?side%3Dcurrent%26opening%3D1";
    const INCOMING = "bpmn-merge:/repo/diagram.incoming.bpmn?side%3Dincoming%26opening%3D1";

    it("attaches both merge panes to the session registered for them, not to a pending SCM pair", () => {
        const store = new DiffPaneStore();
        store.addPendingScm("/repo/diagram.current.bpmn", fakeHandle(LEFT));
        const session = store.registerMerge({ current: CURRENT, incoming: INCOMING });

        const current = fakeHandle(CURRENT);
        const incoming = fakeHandle(INCOMING);
        store.awaitingPaneFor(CURRENT)?.attachPane(current);
        store.awaitingPaneFor(INCOMING)?.attachPane(incoming);

        expect(session.origin).toBe("merge");
        expect(session.sideFor(CURRENT)).toBe("before");
        expect(session.sideFor(INCOMING)).toBe("after");
        expect(session.attachedPanes()).toStrictEqual([current, incoming]);
    });

    it("sweeps a merge session no pane joined", () => {
        const store = new DiffPaneStore();
        const closed: string[] = [];
        store.onSessionClosed((session) => closed.push(session.origin));
        store.registerMerge({ current: CURRENT, incoming: INCOMING });

        vi.advanceTimersByTime(30_000);

        expect(store.findByUri(CURRENT)).toBeUndefined();
        expect(closed).toStrictEqual(["merge"]);
    });

    // ─── merge result comparisons ───────────────────────────────────────────

    it("pre-registers a merge result comparison: the stage left, the working file right", () => {
        const store = new DiffPaneStore();

        const session = store.registerResultComparison(INCOMING, RIGHT);

        expect(session.origin).toBe("merge-result");
        expect([session.sideFor(INCOMING), session.sideFor(RIGHT)]).toStrictEqual([
            "before",
            "after",
        ]);
        expect(store.awaitingPaneFor(RIGHT)).toBe(session);
    });

    it("sweeps a merge result comparison no pane joined", () => {
        const store = new DiffPaneStore();
        store.registerResultComparison(INCOMING, RIGHT);

        vi.advanceTimersByTime(30_000);

        expect(store.findByUri(RIGHT)).toBeUndefined();
    });
});
