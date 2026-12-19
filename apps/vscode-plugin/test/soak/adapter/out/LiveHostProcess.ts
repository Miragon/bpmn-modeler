import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";

const READY_LINE = "Live Host ready";
const READY_TIMEOUT_MS = 90_000;
const STOP_TIMEOUT_MS = 10_000;
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function canListen(port: number, host: string): Promise<boolean> {
    return new Promise((done) => {
        const server = createServer();
        server.once("error", () => done(false));
        server.listen({ port, host, exclusive: true }, () => server.close(() => done(true)));
    });
}

/** One address after the other: Linux refuses a wildcard listener while another probe holds the port. */
async function isFreeOnEveryAddress(
    port: number,
    canListenOn: (port: number, host: string) => Promise<boolean>,
): Promise<boolean> {
    for (const host of ["127.0.0.1", "::1", "0.0.0.0", "::"]) {
        if (!(await canListenOn(port, host))) return false;
    }
    return true;
}

/**
 * A port free on 127.0.0.1, ::1 and both wildcards. macOS lets a dual-stack
 * listener share a port another process holds on 127.0.0.1, and a client of
 * that address then reaches the other process.
 */
export async function freeDualStackPort(
    canListenOn: (port: number, host: string) => Promise<boolean> = canListen,
): Promise<number> {
    for (let attempt = 0; attempt < 50; attempt++) {
        const port = await new Promise<number>((done, fail) => {
            const server = createServer();
            server.once("error", fail);
            server.listen(0, "127.0.0.1", () => {
                const address = server.address();
                server.close(() => done(typeof address === "object" && address ? address.port : 0));
            });
        });
        if (await isFreeOnEveryAddress(port, canListenOn)) return port;
    }
    throw new Error("found no port free on both IPv4 and IPv6");
}

/** The Live Host's health answer over IPv4, addressed as localhost as its LIVE_AUTH=none check wants. */
function healthz(port: number): Promise<number> {
    return new Promise((done) => {
        const call = request(
            {
                host: "127.0.0.1",
                port,
                path: "/healthz",
                headers: { host: `localhost:${port}` },
                timeout: 2_000,
            },
            (response) => {
                response.resume();
                done(response.statusCode ?? 0);
            },
        );
        call.on("error", () => done(0));
        call.on("timeout", () => call.destroy());
        call.end();
    });
}

export interface LiveHostOptions {
    readonly directory: string;
    readonly node: string;
    readonly port: number;
    readonly repository: string;
    readonly contentDirectory: string;
    readonly dataDirectory: string;
    readonly logFile: string;
}

/** designIQ's Live Host from a designIQ state, without auth, in a process group of its own. */
export class LiveHostProcess {
    private constructor(
        private readonly child: ChildProcess,
        private readonly options: LiveHostOptions,
    ) {}

    get pid(): number | undefined {
        return this.child.pid;
    }

    /** Spawns the Live Host; its pid is known at once, so a caller can record it before `ready`. */
    static spawn(options: LiveHostOptions): LiveHostProcess {
        const output = openSync(options.logFile, "a");
        const child = spawn(options.node, ["apps/live-host/src/server.ts"], {
            cwd: options.directory,
            detached: true,
            stdio: ["ignore", output, output],
            env: {
                ...process.env,
                LIVE_AUTH: "none",
                LIVE_DATA_DIR: options.dataDirectory,
                LIVE_HOST_CONTENT_DIR: options.contentDirectory,
                GITHUB_REPO: options.repository,
                PORT: String(options.port),
                LIVE_SHUTDOWN_MS: "3000",
            },
        });
        closeSync(output);
        return new LiveHostProcess(child, options);
    }

    /** Resolves once the host answers; stops it and throws when it never does. */
    async ready(): Promise<void> {
        const deadline = Date.now() + READY_TIMEOUT_MS;
        while (
            Date.now() < deadline &&
            this.child.exitCode === null &&
            this.child.signalCode === null
        ) {
            const logged = readFileSync(this.options.logFile, "utf8");
            if (logged.includes(READY_LINE) && (await healthz(this.options.port)) === 200) return;
            await delay(250);
        }
        await this.stop();
        const tail = readFileSync(this.options.logFile, "utf8").split("\n").slice(-20).join("\n");
        throw new Error(`the Live Host on port ${this.options.port} did not get ready:\n${tail}`);
    }

    async stop(): Promise<void> {
        const pid = this.child.pid;
        if (pid === undefined || this.child.exitCode !== null || this.child.signalCode !== null)
            return;
        const exited = new Promise<void>((done) => this.child.once("exit", () => done()));
        try {
            process.kill(-pid, "SIGTERM");
        } catch {
            return;
        }
        const stopped = await Promise.race([
            exited.then(() => true),
            delay(STOP_TIMEOUT_MS).then(() => false),
        ]);
        if (!stopped) {
            try {
                process.kill(-pid, "SIGKILL");
            } catch {
                // already gone
            }
        }
    }

    get logFile(): string {
        return this.options.logFile;
    }
}
