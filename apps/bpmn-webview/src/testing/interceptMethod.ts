/**
 * Replaces `target[key]` with what `replace` builds from the original and
 * returns the restore. An own property is put back; an inherited one is
 * uncovered again, so the patch leaves no own property behind.
 */
export function interceptMethod<Target extends object, Key extends keyof Target>(
    target: Target,
    key: Key,
    replace: (original: Target[Key]) => Target[Key],
): () => void {
    const hadOwn = Object.hasOwn(target, key);
    const original = target[key];
    target[key] = replace(original);
    return () => {
        if (hadOwn) target[key] = original;
        else Reflect.deleteProperty(target, key);
    };
}
