import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AgentRecordSource } from "../presence/port/AgentRecordSource";

/** One {@link AgentRecordSource} adapter over a folder that does not exist yet. */
export interface AgentRecordSourceContractFixture {
    readonly source: AgentRecordSource;
    readonly folder: string;
    writeFile(name: string, text: string): void;
    /** A path that leads to `folder` over a link. */
    linkToFolder(): string;
    dispose(): void;
}

const LIMIT = 10;

/** The rules the core relies on to read the records of local agents, on a real or an in-memory folder. */
export function describeAgentRecordSourceContract(
    adapter: string,
    createFixture: () => AgentRecordSourceContractFixture,
): void {
    describe(`${adapter} keeps the AgentRecordSource contract`, () => {
        let fixture: AgentRecordSourceContractFixture;
        let source: AgentRecordSource;

        beforeEach(() => {
            fixture = createFixture();
            source = fixture.source;
        });

        afterEach(() => {
            fixture.dispose();
        });

        it("names the files of the folder", async () => {
            fixture.writeFile("a.json", "1");
            fixture.writeFile("b.json", "2");

            const names = (await source.fileNames(fixture.folder)) ?? [];

            expect([...names].sort()).toEqual(["a.json", "b.json"]);
        });

        it("tells a missing folder from an empty one", async () => {
            expect(await source.fileNames(fixture.folder)).toBeUndefined();
        });

        it("reads a file of up to the limit, counted in bytes", async () => {
            fixture.writeFile("full.json", "ä".repeat(LIMIT / 2));
            fixture.writeFile("over.json", `${"ä".repeat(LIMIT / 2)}x`);

            expect(await source.readText(fixture.folder, "full.json", LIMIT)).toBe("äääää");
            expect(await source.readText(fixture.folder, "over.json", LIMIT)).toBeUndefined();
        });

        it("reads nothing from a file that is gone", async () => {
            expect(await source.readText(fixture.folder, "gone.json", LIMIT)).toBeUndefined();
        });

        it("follows links to the real path", async () => {
            fixture.writeFile("a.json", "1");

            expect(await source.realPath(fixture.linkToFolder())).toBe(
                await source.realPath(fixture.folder),
            );
        });

        it("has no real path for what does not exist", async () => {
            expect(await source.realPath(`${fixture.folder}/gone.json`)).toBeUndefined();
        });
    });
}
