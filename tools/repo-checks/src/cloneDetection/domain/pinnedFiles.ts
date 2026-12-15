import type { SpecHelperCalls } from "@miragon/architecture-testing/domain";

import type { FilePin } from "../../repeatedValueSets/domain/repeatedValueSets";

export interface PinFacts {
    /** Type equality assertions that hold a declaration of one file equal to one of another. */
    readonly typePins: readonly FilePin[];
    readonly specHelperCalls: readonly SpecHelperCalls[];
}

type SpecsByHelper = Map<string, Set<string>>;

function pairKey(left: string, right: string): string {
    return `${left}\n${right}`;
}

// A helper's own file is what the specs run, not a side they run it against.
function specsByHelperOfFile(
    specHelperCalls: readonly SpecHelperCalls[],
): Map<string, SpecsByHelper> {
    const byFile = new Map<string, SpecsByHelper>();
    for (const { path: spec, importedFiles, helpers } of specHelperCalls) {
        for (const file of importedFiles) {
            for (const helper of helpers.filter((called) => called.file !== file)) {
                const byHelper = byFile.get(file) ?? new Map<string, Set<string>>();
                const helperKey = pairKey(helper.file, helper.name);
                byHelper.set(helperKey, (byHelper.get(helperKey) ?? new Set<string>()).add(spec));
                byFile.set(file, byHelper);
            }
        }
    }
    return byFile;
}

// One spec that imports both files compares nothing: it may use each for another purpose.
function runByTwoSpecs(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
    return [...left].some((spec) => right.size > 1 || (right.size === 1 && !right.has(spec)));
}

/**
 * Whether pins link all of `paths` into one chain: a type equality assertion between two files, or
 * two specs that each import one of them and run the same imported helper at their top level.
 */
export function pinnedTogether({
    typePins,
    specHelperCalls,
}: PinFacts): (paths: readonly string[]) => boolean {
    const typePinned = new Set(
        typePins.flatMap(({ path, pinnedPath }) => [
            pairKey(path, pinnedPath),
            pairKey(pinnedPath, path),
        ]),
    );
    const specsByHelperOf = specsByHelperOfFile(specHelperCalls);
    const sharesHelper = (left: string, right: string): boolean => {
        const rightSpecs = specsByHelperOf.get(right);
        return [...(specsByHelperOf.get(left) ?? [])].some(([helper, specs]) =>
            runByTwoSpecs(specs, rightSpecs?.get(helper) ?? new Set()),
        );
    };
    const linked = (left: string, right: string): boolean =>
        typePinned.has(pairKey(left, right)) || sharesHelper(left, right);
    return (paths) => {
        const [first, ...others] = new Set(paths);
        if (others.length === 0) {
            return false;
        }
        const reached = [first];
        let unreached = others;
        for (const from of reached) {
            reached.push(...unreached.filter((file) => linked(from, file)));
            unreached = unreached.filter((file) => !reached.includes(file));
        }
        return unreached.length === 0;
    };
}
