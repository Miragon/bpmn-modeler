// Started by the soak's container script under Xvfb: node soak-in-container.mjs <plan.json>
import process from "node:process";
import { pathToFileURL } from "node:url";

import { importComposition } from "./run-typescript.mjs";

const { run } = await importComposition("containerMain.ts");
const importModule = (path) => import(pathToFileURL(path).href);
process.exit(await run(process.argv[2], importModule));
