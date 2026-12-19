import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { READ_ONLY_BANNER_DELAY_MS } from "../domain/documentReadability";
import type { EditingLockTarget, ReadOnlyBannerView } from "../port/readOnlyCanvas";
import { ReadOnlyCanvas } from "./readOnlyCanvas";

function lockTarget() {
    const refusalListeners = new Set<() => void>();
    const log: string[] = [];
    const target: EditingLockTarget = {
        lock: (reason) => log.push(`lock ${reason}`),
        unlock: () => log.push("unlock"),
        onRefused: (listener) => {
            refusalListeners.add(listener);
            return () => refusalListeners.delete(listener);
        },
    };
    const refuse = () => refusalListeners.forEach((listener) => listener());
    return { target, log, refuse, listening: () => refusalListeners.size };
}

function bannerView() {
    const log: string[] = [];
    const view: ReadOnlyBannerView = {
        show: (texts) => log.push(`show ${texts.message.slice(0, 15)}`),
        hide: (announceReturn) => log.push(`hide${announceReturn ? " and announce" : ""}`),
    };
    return { view, log };
}

const BECAME_UNREADABLE = { kind: "becameUnreadable", cause: "unreadableText" } as const;
const BECAME_READABLE = { kind: "becameReadable" } as const;
const BECAME_EMPTY = { kind: "becameUnreadable", cause: "emptyDocument" } as const;
const TURNED_EMPTY = { kind: "causeChanged", cause: "emptyDocument" } as const;
const TURNED_UNREADABLE = { kind: "causeChanged", cause: "unreadableText" } as const;

describe("ReadOnlyCanvas", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("locks the surface at once and shows the banner only after the delay", () => {
        const surface = lockTarget();
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);
        canvas.applyTo(surface.target);

        canvas.follow(BECAME_UNREADABLE);
        expect(surface.log).toEqual(["lock documentUnreadable"]);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS - 1);
        expect(banner.log).toEqual([]);
        vi.advanceTimersByTime(1);

        expect(banner.log).toEqual(["show This file isn't"]);
    });

    it("unlocks at once and shows no banner for a text that turned valid before the delay", () => {
        const surface = lockTarget();
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);
        canvas.applyTo(surface.target);

        canvas.follow(BECAME_UNREADABLE);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS / 2);
        canvas.follow(BECAME_READABLE);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS);

        expect(surface.log).toEqual(["lock documentUnreadable", "unlock"]);
        expect(banner.log).toEqual(["hide"]);
    });

    it("shows the banner at once when the user tries to edit", () => {
        const surface = lockTarget();
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);
        canvas.applyTo(surface.target);
        canvas.follow(BECAME_UNREADABLE);

        vi.advanceTimersByTime(1);
        surface.refuse();
        expect(banner.log).toEqual(["show This file isn't"]);

        surface.refuse();
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS);
        expect(banner.log).toEqual(["show This file isn't"]);
    });

    it("announces the return only after the banner was shown", () => {
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);

        canvas.follow(BECAME_UNREADABLE);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS);
        canvas.follow(BECAME_READABLE);

        expect(banner.log).toEqual(["show This file isn't", "hide and announce"]);
    });

    it("locks a surface built while the document cannot be read, and listens to it alone", () => {
        const first = lockTarget();
        const second = lockTarget();
        const canvas = new ReadOnlyCanvas(bannerView().view);
        canvas.applyTo(first.target);
        canvas.follow(BECAME_UNREADABLE);

        canvas.applyTo(second.target);

        expect(second.log).toEqual(["lock documentUnreadable"]);
        expect(first.listening()).toBe(0);
        expect(second.listening()).toBe(1);
    });

    it("leaves a surface built while readable unlocked", () => {
        const surface = lockTarget();
        const canvas = new ReadOnlyCanvas(bannerView().view);

        canvas.applyTo(surface.target);

        expect(surface.log).toEqual([]);
    });

    it("shows the banner over a surface without a lock, such as the viewer", () => {
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);
        canvas.applyTo(undefined);

        canvas.follow(BECAME_UNREADABLE);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS);

        expect(banner.log).toEqual(["show This file isn't"]);
    });

    it("shows a banner attached late, once it is due", () => {
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas();
        canvas.follow(BECAME_UNREADABLE);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS);

        canvas.attachBanner(banner.view);

        expect(banner.log).toEqual(["show This file isn't"]);
    });

    it("stops its timer and listener on dispose", () => {
        const surface = lockTarget();
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);
        canvas.applyTo(surface.target);
        canvas.follow(BECAME_UNREADABLE);

        canvas.dispose();
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS);

        expect(banner.log).toEqual([]);
        expect(surface.listening()).toBe(0);
    });

    it("says an emptied document is empty", () => {
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);

        canvas.follow(BECAME_EMPTY);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS);

        expect(banner.log).toEqual(["show This file is em"]);
    });

    it("updates a shown banner to the new cause, keeps the lock and does not hide it", () => {
        const surface = lockTarget();
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);
        canvas.applyTo(surface.target);
        canvas.follow(BECAME_EMPTY);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS);

        canvas.follow(TURNED_UNREADABLE);

        expect(banner.log).toEqual(["show This file is em", "show This file isn't"]);
        expect(surface.log).toEqual(["lock documentUnreadable"]);
        expect(canvas.isReadOnly).toBe(true);
    });

    it("shows the newest cause once the banner is due, without its delay starting again", () => {
        const banner = bannerView();
        const canvas = new ReadOnlyCanvas(banner.view);
        canvas.follow(BECAME_UNREADABLE);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS / 2);

        canvas.follow(TURNED_EMPTY);
        expect(banner.log).toEqual([]);
        vi.advanceTimersByTime(READ_ONLY_BANNER_DELAY_MS / 2);

        expect(banner.log).toEqual(["show This file is em"]);
    });
});
