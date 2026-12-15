// SPIKE #3144: the hidden window and the urgent show.
import { describe, expect, it } from "vitest";

import { HostImportThrottle } from "./importThrottle";

const hidden = { hidden: { floorMs: 2000, factor: 4 } };

describe("spike hidden cadence", () => {
    it("waits max(floor, factor x last import) for a hidden push, and imports an urgent one at once", () => {
        const t = new HostImportThrottle<number>();
        expect(t.offer(1, 0, hidden)).toEqual({ kind: "importNow" });
        t.start(0);
        expect(t.ended(1000)).toBeUndefined();
        expect(t.offer(2, 1100, hidden)).toEqual({ kind: "waitUntil", at: 5000 });
        expect(t.offer(3, 1200, { urgent: true })).toEqual({ kind: "importNow" });
    });

    it("uses the floor for a short import", () => {
        const t = new HostImportThrottle<number>();
        t.offer(1, 0, hidden);
        t.start(0);
        t.ended(100);
        expect(t.offer(2, 200, hidden)).toEqual({ kind: "waitUntil", at: 2100 });
        expect(t.offer(3, 300)).toEqual({ kind: "waitUntil", at: 400 });
    });

    it("imports an urgent push right after the running import", () => {
        const t = new HostImportThrottle<number>();
        t.offer(1, 0, hidden);
        t.start(0);
        expect(t.offer(2, 100, { urgent: true })).toEqual({ kind: "held" });
        expect(t.offer(3, 200)).toEqual({ kind: "held" });
        expect(t.ended(1000)).toEqual({ kind: "importNow" });
    });
});
