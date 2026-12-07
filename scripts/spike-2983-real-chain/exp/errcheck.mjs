/* global document */
// Validates the in-page error capture: a thrown error in a timer, a rejected promise and a console.error.
export default async function errcheck(ctx) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    await frames.inner.evaluate(() => {
        setTimeout(() => {
            throw new Error("rc-check thrown in a timer");
        }, 0);
        Promise.reject(new Error("rc-check rejected"));
        console.error("rc-check console.error");
        document.querySelector(".djs-container")?.dispatchEvent(new Event("rc-noop"));
    });
    await lib.delay(300);
    return (await lib.drainPages(frames)).errors;
}
