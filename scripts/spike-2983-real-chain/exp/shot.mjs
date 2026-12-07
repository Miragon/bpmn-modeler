export default async function shot(ctx, { name = "shot" } = {}) {
    await ctx.page.screenshot({ path: `/rc/out/${name}.png` });
    return `/rc/out/${name}.png`;
}
