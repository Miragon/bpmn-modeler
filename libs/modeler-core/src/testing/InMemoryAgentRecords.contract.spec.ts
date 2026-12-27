import { describeAgentRecordSourceContract } from "./agentRecordSourceContract";
import { InMemoryAgentRecords } from "./InMemoryAgentRecords";

describeAgentRecordSourceContract("InMemoryAgentRecords", () => {
    const source = new InMemoryAgentRecords();
    source.missing.add(`${source.folder}/gone.json`);
    return {
        source,
        folder: source.folder,
        writeFile: (name, text) => source.writeFile(name, text),
        linkToFolder: () => {
            source.links.set("/link", source.folder);
            return "/link";
        },
        dispose: () => undefined,
    };
});
