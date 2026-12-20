const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Markup with the ids it defines numbered in order: a connection's marker gets
 * a random one per drawing. Only whole ids are replaced, so `marker-1` leaves
 * `marker-12` alone.
 */
export function withoutIds(markup: string): string {
    const numbers = new Map<string, string>();
    for (const [, id] of markup.matchAll(/\bid="([^"]+)"/g)) {
        if (!numbers.has(id!)) numbers.set(id!, `#${numbers.size}`);
    }
    if (numbers.size === 0) return markup;
    const alternatives = [...numbers.keys()].sort((a, b) => b.length - a.length).map(escaped);
    const whole = new RegExp(`(?<![\\w.:-])(?:${alternatives.join("|")})(?![\\w.:-])`, "g");
    return markup.replace(whole, (id) => numbers.get(id)!);
}
