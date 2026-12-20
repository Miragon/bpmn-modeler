import type { WrittenSelector } from "../domain/selectorCost";

export interface CssSelectorSource {
    read(repoRoot: string): readonly WrittenSelector[];
}
