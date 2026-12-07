// Runs one experiment module in the running session: node call.mjs <module.mjs> ['{"json":"args"}']
const [module, args] = process.argv.slice(2);
const response = await fetch("http://127.0.0.1:9400/", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
        module: module === "quit" ? "quit" : new URL(module, `file://${process.cwd()}/`).href,
        args: args ? JSON.parse(args) : {},
    }),
    signal: AbortSignal.timeout(40 * 60_000),
});
const answer = await response.json();
if (!response.ok) {
    console.error(answer.error);
    process.exit(1);
}
console.log(
    typeof answer.result === "string" ? answer.result : JSON.stringify(answer.result, null, 2),
);
