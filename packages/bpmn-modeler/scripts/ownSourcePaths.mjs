// The bundler marks where each of the package's own files starts with `// src/<path>`. A content
// check reads code, so a folder name such as `src/bpmnlint/` must not count as the lint stack.
// Paths of inlined libraries and npm packages stay: they show what got bundled.
const OWN_SOURCE_PATH_COMMENT = /^\/\/ src\/\S+$/gm;

export function withoutOwnSourcePaths(code) {
    return code.replace(OWN_SOURCE_PATH_COMMENT, "");
}
