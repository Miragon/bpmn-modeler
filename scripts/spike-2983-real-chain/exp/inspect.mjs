// The open tabs and the designiq: documents the extension host holds.
export default async function inspect(ctx) {
    const documents = await ctx.probe("documents", { scheme: "designiq" });
    return {
        windowState: await ctx.probe("windowState"),
        documents: documents.map((document) => ({
            uri: document.uri,
            version: document.version,
            dirty: document.isDirty,
            length: document.text.length,
        })),
    };
}
