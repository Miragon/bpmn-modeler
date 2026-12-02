export interface IdsLike {
    assigned(id: string): unknown;
}

export interface CommandStackLike {
    execute(command: string, context: unknown): void;
}
