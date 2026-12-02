import type { DiagramElementLike } from "../domain/candidates";

export interface ElementRegistryLike {
    getAll(): DiagramElementLike[];
    get(id: string): DiagramElementLike | undefined;
}

export interface IdsLike {
    assigned(id: string): unknown;
}

export interface CommandStackLike {
    execute(command: string, context: unknown): void;
}
