import { spawn, spawnSync } from "node:child_process";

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
            // Reaps VS Code's many processes and passes Ctrl+C on.
            "--init",
            // Chromium's shared memory; the 64 MB default crashes renderers.
            "--shm-size=1g",
            "--security-opt",
            "label=disable",
            ...(engine.includes("podman") ? [] : ["--add-host=host.docker.internal:host-gateway"]),
            ...mounts.flatMap((mount) => ["--volume", mount]),
            ...Object.entries(env).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
            image,
            "bash",
            "-c",
            script,
        ];
        return new Promise((done, fail) => {
            const child = spawn(engine, args, { stdio: "inherit" });
            child.once("error", fail);
            child.once("close", (code) => done(code ?? 1));
        });
    }

    /** Removes the container if it still exists; nothing else. */
    remove(): void {
        spawnSync(this.options.engine, ["rm", "-f", this.options.name], { stdio: "ignore" });
    }
}
