import type { CloneInventory } from "../domain/cloneInventory";

export interface CloneSources {
    read(repoRoot: string): CloneInventory;
}
