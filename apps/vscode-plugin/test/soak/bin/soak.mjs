// corepack yarn workspace vs-code-bpmn-modeler soak:real-chain --designiq <checkout> [options]
import process from "node:process";

import { importComposition } from "./run-typescript.mjs";

const { run } = await importComposition("hostMain.ts");
process.exit(await run(process.argv.slice(2)));
