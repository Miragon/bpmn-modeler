import type { FixtureName } from "./fixtureCatalog";
import type { ScenarioName } from "./scenarioCatalog";
import type { BandHitGoal } from "./soakOptions";
import type { DesignIqFacts } from "./summaryText";

/** One designIQ state as the container runs it: its Live Host's port and its builds. */
export interface StateRunPlan {
    readonly label: string;
    readonly facts: DesignIqFacts;
    readonly port: number;
    /** Paths inside the container. */
    readonly designIqVsix: string;
    readonly peerBundle: string;
}

/** What the host hands the container, as JSON. */
export interface ContainerRunPlan {
    readonly states: readonly StateRunPlan[];
    readonly scenarios: readonly ScenarioName[];
    readonly tries: Readonly<Record<ScenarioName, number>>;
    readonly untilBandHits: BandHitGoal | null;
    readonly vscodeVersion: string | null;
    /** How the container reaches the machine that runs it, such as host.docker.internal. */
    readonly liveHostName: string;
    readonly fixture: {
        readonly name: FixtureName;
        /** The room every participant opens: `<owner>/<repo>/<path>`. */
        readonly room: string;
        /** The fixture's text, inside the container. */
        readonly textPath: string;
    };
    readonly ours: { readonly commit: string; readonly dirty: boolean };
    readonly resultsDirectory: string;
}
