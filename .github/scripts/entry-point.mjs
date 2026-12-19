// Under .github, not scripts/, because the release-lines job checks out only .github.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Node gives import.meta.url the real path but keeps argv[1] as typed, so a
// symlinked path (macOS /tmp) only matches once both sides are resolved.
export function isEntryPoint(moduleUrl, entryPath = process.argv[1]) {
    try {
        return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(entryPath);
    } catch {
        return false;
    }
}
