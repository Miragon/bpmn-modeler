/** Whether one glob, without a leading `!`, matches a `/`-separated path. */
export type GlobMatch = (glob: string, path: string) => boolean;

/** Globs in which one that starts with `!` takes back what the others match, as Stryker reads `mutate`. */
export class GlobList {
    constructor(
        private readonly globs: readonly string[],
        private readonly globMatch: GlobMatch,
    ) {}

    matches(path: string): boolean {
        const matchesPath = (glob: string): boolean => this.globMatch(glob, path);
        const excluded = this.globs.filter((glob) => glob.startsWith("!"));
        const included = this.globs.filter((glob) => !glob.startsWith("!"));
        return included.some(matchesPath) && !excluded.some((glob) => matchesPath(glob.slice(1)));
    }
}
