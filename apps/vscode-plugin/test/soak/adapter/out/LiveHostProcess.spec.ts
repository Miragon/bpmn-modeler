import { describe, expect, it } from "vitest";

import { freeDualStackPort } from "./LiveHostProcess";

const WILDCARDS = new Set(["0.0.0.0", "::"]);

/** Linux's rule: a wildcard listener is refused while another listener holds the port, and the other way round. */
function linuxListenProbe() {
    const held = new Set<string>();
    return async (_port: number, host: string): Promise<boolean> => {
        const clashes = [...held].some((other) => WILDCARDS.has(host) || WILDCARDS.has(other));
        if (clashes) return false;
        held.add(host);
        await new Promise((done) => setTimeout(done, 1));
        held.delete(host);
        return true;
    };
}

describe("freeDualStackPort", () => {
    it("finds a free port on a Linux host, where a wildcard listener clashes with a specific one held at once", async () => {
        await expect(freeDualStackPort(linuxListenProbe())).resolves.toBeGreaterThan(0);
    });

    it("refuses a port that one of the addresses cannot listen on", async () => {
        await expect(freeDualStackPort(async (_port, host) => host !== "::1")).rejects.toThrow(
            "found no port free on both IPv4 and IPv6",
        );
    });
});
