/** Waits on the event loop, so Playwright's and the peer's sockets keep flowing. */
export function waitPrecisely(now: () => number, ms: number): Promise<void> {
    const until = now() + ms;
    return new Promise((done) => {
        const spin = () => (now() >= until ? done() : setImmediate(spin));
        spin();
    });
}
