// Electron main entry for the standalone desktop app.
// Points Theia at the ./plugins directory bundled with the app and wires
// up auto-updates (only in packaged builds — disabled during dev).

const path = require("path");
const { existsSync } = require("fs");
const { pathToFileURL } = require("url");
const { app } = require("electron");
const { StandaloneInstallation } = require("./standalone-installation");

const isInsideAsar = __dirname.includes(".asar");
const bundledPluginsDir = isInsideAsar
    ? path.join(process.resourcesPath, "app", "plugins")
    : path.resolve(__dirname, "..", "plugins");

process.env.THEIA_DEFAULT_PLUGINS = `local-dir:${bundledPluginsDir}`;

if (StandaloneInstallation.of(app).receivesUpdates) {
    const { autoUpdater } = require("electron-updater");
    void app.whenReady().then(() => {
        autoUpdater.checkForUpdatesAndNotify().catch((err) => {
            console.error("Auto-update check failed:", err);
        });
    });
}

const mainEntry = path.resolve(__dirname, "../lib/backend/electron-main.js");
if (!existsSync(mainEntry)) {
    console.error("ERROR: lib/backend/electron-main.js not found.");
    console.error(
        "Run `corepack yarn workspace standalone run rebuild && corepack yarn workspace standalone build` first.",
    );
    process.exit(1);
}

// Theia bundles the Electron main process as an ES module.
import(pathToFileURL(mainEntry).href).catch((error) => {
    console.error("ERROR: Failed to start the Theia Electron main process.", error);
    process.exit(1);
});
