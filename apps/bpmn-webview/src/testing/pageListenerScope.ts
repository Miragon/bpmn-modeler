type ListenerTarget = Window | Document;

type ListenerArguments = [
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
];

interface Registration {
    readonly target: ListenerTarget;
    readonly args: ListenerArguments;
}

/**
 * Records the listeners added to `window` and `document` while it is open and
 * removes them on {@link close}. A bootstrapped webview never removes its
 * page listeners, so without this a second webview on the same test page
 * would leave the first one answering the host's messages too.
 */
export class PageListenerScope {
    private readonly registrations: Registration[] = [];
    private readonly restores: Array<() => void> = [];

    constructor() {
        this.record(window);
        this.record(document);
    }

    close(): void {
        for (const restore of this.restores.splice(0)) restore();
        for (const { target, args } of this.registrations.splice(0)) {
            target.removeEventListener(...args);
        }
    }

    private record(target: ListenerTarget): void {
        // Vitest's browser runner puts its own addEventListener on the window to
        // count the page's error listeners; deleting the property would drop it.
        const hadOwn = Object.hasOwn(target, "addEventListener");
        const add = target.addEventListener;
        const registrations = this.registrations;
        target.addEventListener = function (this: ListenerTarget, ...args: ListenerArguments) {
            registrations.push({ target, args });
            add.apply(this, args);
        } as typeof target.addEventListener;
        this.restores.push(() => {
            if (hadOwn) target.addEventListener = add;
            else Reflect.deleteProperty(target, "addEventListener");
        });
    }
}
