import type { CommitHistory } from "../../history/port/CommitHistory";
import {
    checkReplayDepth,
    type MissedPartnerReplay,
    REPLAY_READ_DEPTH,
    replayedCommits,
    replayMissedPartnersInTree,
} from "../domain/missedPartnerReplay";
import type { ScriptSources } from "../port/ScriptSources";
import type { SourceStructure } from "../port/SourceStructure";
import { moveOnlyFilesOfCommits } from "./moveOnlyFilesService";

export interface MissedPartnerReplayPorts {
    readonly history: CommitHistory;
    readonly sources: SourceStructure;
    readonly scripts: ScriptSources;
}

export function replayMissedPartnersAtHead(
    { history, sources, scripts }: MissedPartnerReplayPorts,
    repoRoot: string,
): MissedPartnerReplay {
    const commits = history.firstParentCommits(repoRoot, "HEAD", REPLAY_READ_DEPTH);
    checkReplayDepth(commits.length);
    const moveOnly = moveOnlyFilesOfCommits(
        { history, scripts },
        repoRoot,
        replayedCommits(commits),
    );
    return replayMissedPartnersInTree(sources.read(repoRoot), commits, moveOnly);
}
