// Third run: a look at the mode strip and at what an empty peer text shows, before the measured runs.
/* global document */
export default async function explore3(ctx, { empty = true } = {}) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const L3 = await import(`./lib3.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const { lib, common, frames, peer } = await L2.freshOpen(ctx);
    const strip = await L3.modeStrip(frames);
    const out = { strip };
    if (empty) {
        peer.write("");
        const settled = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        out.afterEmpty = L2.short(settled, ctx.now() - 3000, common);
        out.quickPick = await L3.quickPick(page);
        out.shapes = await L3.shapeCount(frames);
        await page.screenshot({ path: "/rc/out/explore-empty.png" });
        await page.keyboard.press("Escape");
        const afterEscape = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        out.afterEscape = L2.short(afterEscape, ctx.now() - 3000, common);
        out.pageText = await frames.inner.evaluate(() => document.body.innerText.slice(0, 600));
        await page.screenshot({ path: "/rc/out/explore-escape.png" });
    }
    return out;
}
