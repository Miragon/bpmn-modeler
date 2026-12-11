import { spawnSync } from "node:child_process";

import { run, VSCODE_RUN_FLAGS } from "../../../smoke/containerImage.mjs";

export interface ContainerRunOptions {
    readonly engine: string;
    readonly image: string;
    readonly name: string;
    readonly label: string;
    readonly mounts: readonly string[];
    readonly env: Readonly<Record<string, string>>;
    readonly script: string;
}

/** The host name a container reaches its host by, per engine. */
export function hostNameFor(engine: string): string {
    return engine.includes("podman") ? "host.containers.internal" : "host.docker.internal";
}

/** One named, labelled container, so a cleanup removes exactly it, also after an interrupt. */
export class ContainerRun {
    constructor(private readonly options: ContainerRunOptions) {}

    run(): Promise<number> {
        const { engine, image, name, label, mounts, env, script } = this.options;
        const args = [
            "run",
            "--rm",
            "--name",
            name,
            "--label",
            label,
            ...VSCODE_RUN_FLAGS,
            ...(engine.includes("podman") ? [] : ["--add-host=host.docker.internal:host-gateway"]),
            ...mounts.flatMap((mount) => ["--volume", mount]),
            ...Object.entries(env).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
            image,
            "bash",
            "-c",
            script,
        ];
        return run(engine, args);
    }

    /** Removes the container if it still exists; nothing else. */
    remove(): void {
        spawnSync(this.options.engine, ["rm", "-f", this.options.name], { stdio: "ignore" });
    }
}
