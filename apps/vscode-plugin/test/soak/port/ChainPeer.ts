/** The scripted second participant: a designIQ client writing into the room's text. */
export interface ChainPeer {
    /** The room's text as this client holds it: what every participant converges on. */
    text(): string;
    /** Writes the whole text as designIQ's clients do, by line hunks; returns the write's epoch time. */
    write(text: string): number;
    /** When the room's text last changed, by any participant. */
    lastChangeAt(): number;
    /** How often the connection to the Live Host dropped so far; the text it holds goes stale meanwhile. */
    connectionLosses(): number;
}
