export const PEER_PRESENCE_TEXTS = {
    list: "Also working on this diagram",
} as const;

/** Every key the presence of others passes to translate(). */
export const PEER_PRESENCE_KEYS: readonly string[] = Object.values(PEER_PRESENCE_TEXTS);
