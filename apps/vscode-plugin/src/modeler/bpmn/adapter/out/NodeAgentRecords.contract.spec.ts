import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { describeAgentRecordSourceContract } from "@miragon/bpmn-modeler-core/testing";
import { describe, expect, it } from "vitest";

import { NodeAgentRecords } from "./NodeAgentRecords";

const temporaryDirectory = (): string =>
    realpathSync(mkdtempSync(join(tmpdir(), "agent-records-contract-")));

describeAgentRecordSourceContract("VS Code's NodeAgentRecords on a real folder", () => {
    const root = temporaryDirectory();
    const folder = join(root, "agents");
    return {
        source: new NodeAgentRecords(),
        folder,
        writeFile: (name, text) => {
            mkdirSync(folder, { recursive: true });
            writeFileSync(join(folder, name), text);
        },
        linkToFolder: () => {
            const link = join(root, "link");
            // A junction needs no rights on Windows; other systems ignore the type.
            symlinkSync(folder, link, "junction");
            return link;
        },
        dispose: () => rmSync(root, { recursive: true, force: true }),
    };
});

describe("NodeAgentRecords", () => {
    it("reads no folder that is named like a record", async () => {
        const root = temporaryDirectory();
        mkdirSync(join(root, "a.json"));

        expect(await new NodeAgentRecords().readText(root, "a.json", 1_000)).toBeUndefined();

        rmSync(root, { recursive: true });
    });

    it("names the system the extension runs on", () => {
        expect(new NodeAgentRecords().system).toEqual({
            platform: process.platform,
            env: process.env,
            home: homedir(),
        });
    });
});
