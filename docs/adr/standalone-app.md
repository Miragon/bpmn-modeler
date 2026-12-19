# Standalone app

- Status: accepted
- Last reviewed: 2026-12-19

## Context

The standalone app loads the VS Code extension in Theia/Electron and ships as a
packaged desktop application, on Linux inside a Flatpak sandbox. It inherits
Theia's dependency tree, its Electron runtime and a git and language-grammar
setup that users cannot be asked to provide. This topic records the constraints on
that tree. Release routing and publishing are in
[Release and publishing](release-and-publishing.md).

## Contents

- [Theia and Electron runtime](#theia-and-electron-runtime)
- [Dependency security overrides](#dependency-security-overrides)
- [Stale plugin writes](#stale-plugin-writes)
- [Linux Git](#linux-git)
- [Built-in languages](#built-in-languages)
- [Windows packages](#windows-packages)
- [Restored view containers](#restored-view-containers)
- [Modeler tabs in secondary windows](#modeler-tabs-in-secondary-windows)
- [Extension role folders](#extension-role-folders)

## Decision

### Theia and Electron runtime

- All Theia extensions must resolve the same core widget runtime: duplicate core
  instances apply Inversify decorators to the shared Lumino Widget twice and stop
  the frontend from starting. The
  [runtime compatibility check](../../apps/standalone/scripts/theia-runtime.test.mjs)
  uses Theia's extension discovery to verify module resolution in CI.
- Use `@theia/scm` and the Timeline integration for Git history. The deprecated
  `@theia/scm-extra` stopped publishing in 1.75, and keeping its last release
  brings in an older core.
- Pin Electron to an exact version in `@theia/electron`'s peer major, at or above
  that peer, and do not override it independently in electron-builder. Patch
  releases within a major keep the native-module ABI, so running ahead of Theia's
  exact peer is allowed when a security advisory needs a newer patch before Theia
  ships one; return to Theia's peer once it reaches the fixed version.
- Electron 44, which Theia 1.77 needs, supports macOS 13 and later only;
  `electron-builder.yml` declares that minimum so older systems refuse the app
  instead of failing at launch.
- Since Theia 1.77 the backend and the Electron main process are bundled as ES
  modules (`lib/backend` declares `"type": "module"`). The app's main script and
  `libs/standalone-extension` stay CommonJS: Theia's esbuild bundles CommonJS
  extensions, and the main script loads the backend with a dynamic `import()`.
  Converting buys nothing yet; Theia's planned Inversify 7 and 8 upgrades may force
  it.
- Keep the app in ASAR but unpack only the generated `lib/backend/native/rg*`
  binary used for file search: a native subprocess cannot execute from inside
  ASAR, and unpacking all app code is not needed. Theia resolves the unpacked
  sidecar path since 1.76
  ([packaged binary check](../../apps/standalone/scripts/packaged-runtime.test.mjs),
  [Quick Open check](../../apps/standalone/scripts/packaged-search.test.mjs)).

### Dependency security overrides

An advisory in node-gyp's tree is addressed with a root resolution instead of
waiting for upstream: `tar` is pinned to a fixed version. `shell-quote` needs none,
since npm-run-all's `^1.6.1` already resolves a fixed release. Theia 1.77 replaced
the unmaintained `decompress` with its own extractors (the CLI's `extract-archive`
and `@theia/filesystem`'s `ArchiveExtractorImpl`), which skip links and reject
entries that leave the destination, so the earlier `@xhmikosr/decompress` patch is
gone.

- The `tar` override crosses node-gyp's declared major range, so file/stream
  extraction options and electron-builder's extraction path are tested.
- The override stays on tar 7. Tar 8 replaced the stream and callback API that
  node-gyp and electron-builder call, so the advisories fixed only in 8 stay open
  until those callers move to it.
- [Dependency security tests](../../apps/standalone/scripts/dependency-security.test.mjs)
  run in CI for shell-operator rejection, tar decompression limits, VSIX
  extraction, extension identity, and Theia's extractors skipping links and
  rejecting paths outside the destination. CI audits direct dependencies at high severity and transitive ones
  at critical. These check exercised interfaces and the resolved graph, not every
  host package or upstream's trustworthiness, and do not imply lower-severity
  findings are remediated.
- Monaco's DOMPurify is not overridden. `@theia/monaco-editor-core` runs a copy
  vendored in its bundle and only declares the package, so a resolution would
  close the alerts without changing the code that runs. They stay open until Theia
  ships a Monaco with a fixed copy; patching the vendored file would mean
  maintaining a sanitizer inside Monaco.
- Review the overrides when Theia or node-gyp changes and remove them once callers
  declare compatible fixed dependencies. Suppressing the advisory would leave the
  maintenance problem unresolved.

### Stale plugin writes

The core merges a page edit the host refused because the document changed while it was written
([Crossing edits](crossing-edits.md)), and relies on `workspace.applyEdit` answering `false` for an
edit built on an older document version, as VS Code does. Theia 1.77 drops the version the plugin
host sends (`toMonacoWorkspaceEdit` copies no `versionId`), so the frontend applied a minimal
replacement computed on the older text to the newer one and answered it as applied
([#3120](https://github.com/Miragon/bpmn-modeler/issues/3120)).

- A Yarn patch of `@theia/plugin-ext` (`.yarn/patches/`, a root resolution) passes
  `versionId: modelVersionId`, as VS Code's `reviveWorkspaceEditDto` does. Theia's bulk edit then
  refuses the edit when the model moved. It is one line and covers every plugin edit, rename and
  code action included, as in VS Code.
- Rejected: a frontend command in `libs/standalone-extension` that writes at an expected version.
  It adds a second write path to the shared extension for one host, while the patch restores the
  rule `workspace.applyEdit` already promises.
- Cost: the patch is pinned to the Theia version. A Theia upgrade has to carry it over or drop it
  once upstream passes the version;
  [the workspace edit spec](../../libs/standalone-extension/src/plugin-workspace-edit.spec.ts)
  fails when the patch is lost.

### Linux Git

Use `org.freedesktop.Platform` at runtime and `org.freedesktop.Sdk` only for
building. Bundle Git under `/app` from the checksum-pinned source archive in
[`git.yml`](../../apps/standalone/flatpak/git.yml), following Obsidian's Flatpak
packaging. Disable Perl, Rust and Tcl/Tk components; the modeler uses the Git CLI
and its HTTPS helper. The Platform runtime supplies SSH and `--socket=ssh-auth`
lets sandboxed Git use the host's SSH agent. The
[release workflow](../../.github/workflows/publish-standalone.yml) checks Git in the
finished application's runtime, not the build SDK.

Shipping the full SDK at runtime would add development tools, and forwarding Git to
the host would need general host-command permission. The cost is that the package
carries its own Git version (update the source URL and checksum for Git fixes) and
that Git stays sandboxed: host-only credential helpers and hook dependencies need
sandbox-compatible alternatives.

### Built-in languages

The standalone host ships common syntax grammars without requiring users to install
extensions. Declare the Open VSX `eclipse-theia.builtin-extension-pack` VSIX at an
exact version in the standalone `theiaPlugins` manifest, and keep the existing
explicit `vscode.git` pin rather than upgrading Git with a language change. Use
Theia's standard downloader to expand `extensionPack` and resolve dependencies; do
not maintain a separate list of downloaded plugins. electron-builder copies the
result as extra resources.

- Exclude only `vscode.prompt` and `vscode.terminal-suggest` via
  `theiaPluginsExcludeIds`: the pack references both but Open VSX returns no
  versions for either, which otherwise fails the whole preparation. Keep every other
  download error fatal rather than enabling `--ignore-errors`, and recheck the
  exclusions when updating the pack.
- The [runtime configuration test](../../apps/standalone/scripts/theia-runtime.test.mjs)
  guards the pack pin, the exclusions, retained language members and fatal download
  errors; the [packaged runtime test](../../apps/standalone/scripts/packaged-runtime.test.mjs)
  checks representative language registrations in the artifact.
- Grammars work offline after installation, but the pin does not make downloads
  reproducible (the pack's members and their dependencies resolve to the latest
  Theia-compatible versions at download time). Grammars are not language-server
  support, and prompt-file support and terminal suggestions do not ship.

### Windows packages

Users without administrator rights or with managed machines need the app without running
an installer. Windows ships as an NSIS installer and as a zip of the unpacked app, as
Camunda Modeler does. The zip is attached only to the versioned release, not to the
`standalone-latest` updater feed: electron-updater on Windows installs the NSIS build, so
the app checks for updates only when the NSIS uninstaller sits next to its executable.
The [installation test](../../apps/standalone/scripts/standalone-installation.test.mjs)
guards that check and the targets. Cost: the zip updates only by downloading a newer zip
and registers no file associations.

### Restored view containers

Theia stores a plugin view container's title and icon in the saved layout and restores
them over the ones the extension contributes now. It also leaves an existing view widget
in the container the layout kept it in and closes a newly contributed container as empty.
When the extension gave [Add-ons and Deploy](add-ons.md#vs-code) their own containers,
an updated app would therefore have kept the old layout. `libs/standalone-extension`
rebinds Theia's `PluginViewRegistry` to give a restored container the current title and
icon and to take a view out of a container that no longer lists it, so Theia builds it
anew in its own container. A view the user dragged keeps its place.

### Modeler tabs in secondary windows

Moving a webview between windows reloads its iframe, so a modeler must hand its pending
edits to the host buffer first. `libs/standalone-extension` flushes before every move it
can intercept: extracting a tab, "Move View to Main Window" and closing a secondary
window. Since Theia 1.77, tabs also move by native drag and drop, and Lumino re-parents a
dropped tab synchronously, leaving no point to flush. Modeler tabs therefore cannot be
dragged out of a secondary window or dropped into one that is already open; other tabs
can. Cost: a detached modeler moves back only by the command or by closing its window.

### Extension role folders

`libs/standalone-extension` is a `hexagonal` workspace ([role folders](role-folders.md)).
Its contributions and the Theia services it rebinds sit in `adapter/in/`, because Theia
calls them; the widget flush and transition queue they share sit in `service/`; the flush
reply table and the modeler's view types and ids in `domain/`. `frontend-module.ts` stays
the entry and the composition root, so the `theiaExtensions` manifest is unchanged. The
extension implements no port of its own, so it has no `port/` or `adapter/out/`.

- **Why:** a rebound Theia service, such as `ModelerSecondaryWindowHandler`, calls the
  flush service, and only inbound adapters may import a service; as `adapter/out/` it
  would also be imported by the contribution that types its injected handler with it.
- **Cost:** `adapter/in/` holds every Theia-facing class, so the folders separate the
  shared flush logic from them but not one kind of Theia hook from another.
