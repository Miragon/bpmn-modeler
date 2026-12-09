// Visually hidden; it only takes keys while a re-import redraws the panel.
const HOLDER_STYLE =
    "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;" +
    "overflow:hidden;resize:none;pointer-events:none;clip-path:inset(50%)";

/**
 * Holds the focus while an import redraws the panel field the user typed into.
 * With the focus on the page's body, diagram-js gives it to the canvas, where a key
 * meant for the field runs a shortcut (Backspace deletes the selected element). The
 * holder is a hidden text area, so the keys typed meanwhile can go into the field.
 */
export class PanelFocusHold {
    private holder: HTMLTextAreaElement | undefined;

    private moved = false;

    // The focus leaves the holder on purpose while a pop-up opens or a field takes it back.
    private handingOver = false;

    private readonly lostFocus = (): void => {
        if (!this.handingOver) {
            // The blur may come from the holder's own removal, which a nested removal breaks.
            const holder = this.holder;
            this.moved = true;
            this.release(false);
            queueMicrotask(() => holder?.remove());
        }
    };

    private readonly pressed = (): void => this.userMoved();

    // An open pop-up's focus trap pulls the focus back on a focusin outside it; the
    // window's capture phase runs before the trap's listener on the document.
    private readonly hideFromFocusTraps = (event: Event): void => {
        if (event.target === this.holder) {
            event.stopImmediatePropagation();
        }
    };

    /** Takes the focus, unless the holder has it already from an earlier import. */
    hold(): void {
        if (this.holder && document.activeElement === this.holder) {
            return;
        }
        this.release();
        this.moved = false;
        const holder = document.createElement("textarea");
        holder.className = "miragon-panel-input-hold";
        holder.tabIndex = -1;
        holder.setAttribute("aria-hidden", "true");
        holder.setAttribute("style", HOLDER_STYLE);
        holder.addEventListener("blur", this.lostFocus);
        document.addEventListener("pointerdown", this.pressed, true);
        window.addEventListener("focusin", this.hideFromFocusTraps, true);
        document.body.append(holder);
        this.holder = holder;
        holder.focus({ preventScroll: true });
    }

    /** Whether the user clicked or moved the focus since the hold began. */
    get userHasMoved(): boolean {
        return this.moved;
    }

    /** Lets the focus leave the holder without counting as the user's move. */
    expectHandOver(): void {
        this.handingOver = true;
    }

    /** Ends the hold by running `focus`, which moves the focus into a field; returns the keys typed meanwhile. */
    handOver(focus: () => void): string {
        const caught = this.holder?.value ?? "";
        this.handingOver = true;
        try {
            focus();
        } finally {
            this.release();
        }
        return caught;
    }

    release(removeHolder = true): void {
        this.handingOver = false;
        document.removeEventListener("pointerdown", this.pressed, true);
        window.removeEventListener("focusin", this.hideFromFocusTraps, true);
        const holder = this.holder;
        this.holder = undefined;
        holder?.removeEventListener("blur", this.lostFocus);
        if (removeHolder) {
            holder?.remove();
        }
    }

    private userMoved(): void {
        this.moved = true;
        this.release();
    }
}
