/**
 * The `node:path` posix functions the domain computes workspace paths with,
 * held to Node's answers by a parity spec, so a domain module needs no
 * platform module.
 */

const SEPARATOR = "/";
const PARENT = "..";
const CURRENT = ".";

/** The last segment, trailing `/` ignored; `""` for a root or an empty path. */
export function basename(path: string): string {
    const withoutTrailingSeparators = path.slice(0, endWithoutTrailingSeparators(path));
    return withoutTrailingSeparators.slice(withoutTrailingSeparators.lastIndexOf(SEPARATOR) + 1);
}

/** Everything before the last segment, trailing `/` ignored; `.` when there is none. */
export function dirname(path: string): string {
    const isAbsolute = path.startsWith(SEPARATOR);
    const lastSegmentEnd = endWithoutTrailingSeparators(path);
    const parentEnd = path.lastIndexOf(SEPARATOR, lastSegmentEnd - 1);
    if (parentEnd <= 0) {
        return isAbsolute ? SEPARATOR : CURRENT;
    }
    // Node keeps a second leading `/` and the separators that repeat before the last segment.
    return isAbsolute && parentEnd === 1 ? "//" : path.slice(0, parentEnd);
}

/** The last segment from its last `.`, unless that `.` starts it; `..` has none. */
export function extname(path: string): string {
    const name = basename(path);
    const dot = name.lastIndexOf(CURRENT);
    return dot <= 0 || name === PARENT ? "" : name.slice(dot);
}

/** Resolves `.` and `..` and collapses repeated `/`, keeping a trailing one; `..` climbs no higher than `/`. */
export function normalize(path: string): string {
    const isAbsolute = path.startsWith(SEPARATOR);
    const hasTrailingSeparator = path.endsWith(SEPARATOR);
    const resolved = resolvedSegments(path, !isAbsolute).join(SEPARATOR);
    if (resolved === "") {
        if (isAbsolute) {
            return SEPARATOR;
        }
        return hasTrailingSeparator ? `${CURRENT}${SEPARATOR}` : CURRENT;
    }
    const withTrailing = hasTrailingSeparator ? `${resolved}${SEPARATOR}` : resolved;
    return isAbsolute ? `${SEPARATOR}${withTrailing}` : withTrailing;
}

/**
 * The path from `from` to `to`. A relative input is read from `/`, where Node
 * reads it from the process's directory, which the domain does not know.
 */
export function relative(from: string, to: string): string {
    const fromSegments = resolvedSegments(from, false);
    const toSegments = resolvedSegments(to, false);
    let shared = 0;
    while (
        shared < fromSegments.length &&
        shared < toSegments.length &&
        fromSegments[shared] === toSegments[shared]
    ) {
        shared++;
    }
    const climbs = fromSegments.slice(shared).map(() => PARENT);
    return [...climbs, ...toSegments.slice(shared)].join(SEPARATOR);
}

// A scan, not `/\/+$/`: that regex backtracks quadratically on a long run of `/`.
function endWithoutTrailingSeparators(path: string): number {
    let end = path.length;
    while (end > 0 && path[end - 1] === SEPARATOR) {
        end--;
    }
    return end;
}

function resolvedSegments(path: string, keepsParentsAboveStart: boolean): string[] {
    const segments: string[] = [];
    for (const segment of path.split(SEPARATOR)) {
        if (segment === "" || segment === CURRENT) {
            continue;
        }
        if (segment !== PARENT) {
            segments.push(segment);
        } else if (segments.length > 0 && segments[segments.length - 1] !== PARENT) {
            segments.pop();
        } else if (keepsParentsAboveStart) {
            segments.push(PARENT);
        }
    }
    return segments;
}
