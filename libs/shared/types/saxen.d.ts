/** The part of `saxen`, which ships no `.d.ts`, that the differential spec of the markup scan reads. */
declare module "saxen" {
    export class Parser {
        on(event: "openTag", handler: (name: string) => void): this;
        on(event: "closeTag", handler: (name: string) => void): this;
        on(
            event: "comment" | "cdata" | "question" | "attention",
            handler: (text: string) => void,
        ): this;
        on(event: "error", handler: (error: Error) => void): this;
        parse(xml: string): Error | undefined;
    }
}
