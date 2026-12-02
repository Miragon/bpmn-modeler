import { dirname, normalize } from "./posixPath";

const FILE_SCHEME = "file://";
const UNC_ROOT = /^[\\/]{2}(?=[^\\/])/;
const UNC_SHARE_ROOT = /^\/\/[^/]+\/[^/]+\/?$/;
const WINDOWS_DRIVE = /^[A-Za-z]:/;
const SLASHED_DRIVE = /^\/[A-Za-z]:/;
const LEADING_DRIVE = /^\/?[A-Za-z]:/;
const SLASHED_DRIVE_ROOT = /^\/[A-Za-z](:|%3A)\/?$/i;

/**
 * The spelling of an absolute workspace path that hosts and the core exchange:
 * `/`-separated and normalised like `posix.normalize`, except that a UNC root
 * keeps its leading `//` and a `file://` scheme stays intact. `posix.normalize`
 * collapses both, and on Windows `/server/share/…` names a folder on the
 * current drive, not the share.
 */
export function toWorkspacePath(path: string): string {
    return joinWorkspacePath(path);
}

/**
 * The directory holding `path`, or `undefined` at a root: the filesystem root,
 * a drive root (`file://C:`, `/c:`, `file:///c%3A`), or the share root of a
 * UNC path, spelled `//server/share`, `file:////server/share` or
 * `file://server/share`. Above a drive or share root, `/` names the current
 * drive on Windows and a server names no folder.
 */
export function parentWorkspacePath(path: string): string | undefined {
    const scheme = path.startsWith(FILE_SCHEME) ? FILE_SCHEME : "";
    const schemeless = path.slice(scheme.length);
    // VS Code puts a UNC server where IntelliJ puts a Windows drive.
    const namesServer =
        scheme !== "" && !schemeless.startsWith("/") && !WINDOWS_DRIVE.test(schemeless);
    if (
        SLASHED_DRIVE_ROOT.test(schemeless) ||
        UNC_SHARE_ROOT.test(namesServer ? `//${schemeless}` : schemeless)
    ) {
        return undefined;
    }
    const parent = dirname(schemeless);
    return parent === schemeless || parent === "." ? undefined : scheme + parent;
}

/** The folder or file name a path ends in, a trailing `/` ignored; a root names itself. */
export function lastWorkspacePathSegment(path: string): string {
    return path.split("/").filter(Boolean).pop() ?? path;
}

/** The file or folder name a URI string shows, its query and fragment ignored. */
export function uriDisplayName(uri: string): string {
    return lastWorkspacePathSegment(decodedUriBeforeQueryOrFragment(uri));
}

/**
 * The absolute path a `file:` URI string names, decoded, its query and
 * fragment ignored; a UNC server in the authority keeps its `//`.
 */
export function filePathOfUri(uri: string): string {
    const path = withoutFileScheme(decodedUriBeforeQueryOrFragment(uri));
    return path.startsWith("/") || WINDOWS_DRIVE.test(path) ? path : `//${path}`;
}

// IntelliJ's file URLs are not percent-encoded, so a `%` that starts no escape stays as written.
function decodedUriBeforeQueryOrFragment(uri: string): string {
    const [beforeQueryOrFragment] = uri.split(/[?#]/);
    try {
        return decodeURIComponent(beforeQueryOrFragment);
    } catch {
        return beforeQueryOrFragment;
    }
}

/** The path a `file://` URI names, for the hosts that accept both spellings. */
export function withoutFileScheme(path: string): string {
    return path.startsWith(FILE_SCHEME) ? path.slice(FILE_SCHEME.length) : path;
}

/**
 * `posix.join` spelled like {@link toWorkspacePath}. Only `directory` can open
 * a UNC root: joining onto `/` must not turn `//.git` into one.
 */
export function joinWorkspacePath(directory: string, ...segments: string[]): string {
    const scheme = directory.startsWith(FILE_SCHEME) ? FILE_SCHEME : "";
    const path = directory.slice(scheme.length);
    const uncRoot = UNC_ROOT.test(path) ? "/" : "";
    const joined = [path, ...segments]
        .filter((segment) => segment !== "")
        .join("/")
        .replace(/\\/g, "/");
    return scheme + uncRoot + normalize(joined);
}

/**
 * A workspace path as `node:fs` reads it: a host spells a Windows path as
 * `uri.path` (`/c:/a`), which Node would resolve below the current drive.
 */
export function fileSystemPathOf(path: string): string {
    return SLASHED_DRIVE.test(path) ? path.slice(1) : path;
}

/**
 * Windows ignores a drive letter's case, but VS Code lowercases it while git
 * and IntelliJ keep the case they were given, so a path compared or keyed
 * across them is folded first.
 */
export function withLowerCaseDrive(path: string): string {
    return path.replace(LEADING_DRIVE, (drive) => drive.toLowerCase());
}
