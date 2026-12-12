/** The peer's connection to the Live Host, which the soak can hold to play a peer with latency. */
export interface PeerLink {
    /** Buffers what the peer sends and receives until `resume`. */
    hold(): void;
    /** Delivers what was buffered, in order, and lets the connection flow again. */
    resume(): void;
}
