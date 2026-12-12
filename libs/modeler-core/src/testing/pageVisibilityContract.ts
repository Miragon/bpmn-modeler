import { describe, expect, it } from "vitest";

import { PageVisibility } from "../kernel/domain/pageVisibility";
import { PageVisibilityReport } from "../kernel/port/pageVisibilityReport";

/** One page whose tab is open and shown, and the host's hand on that tab. */
export interface PageVisibilityContractFixture {
    readonly report: PageVisibilityReport;
    /** Whether the host keeps this page alive while its tab is hidden. */
    readonly keepsPageWhenHidden: boolean;
    hideTab(): void;
    showTab(): void;
}

/**
 * The rules the core relies on to owe a page kept hidden its imports: a hide
 * and a show are each reported, with the value `current()` reads then.
 */
export function describePageVisibilityContract(
    name: string,
    open: () => PageVisibilityContractFixture,
): void {
    describe(`${name} keeps the page visibility contract`, () => {
        it("reads the page of a shown tab as shown", () => {
            expect(open().report.current()).toBe("shown");
        });

        it("reports a hide and a show with the value current() reads then", () => {
            const fixture = open();
            const reported: { page: PageVisibility; read: PageVisibility }[] = [];
            fixture.report.onDidChange((page) =>
                reported.push({ page, read: fixture.report.current() }),
            );

            fixture.hideTab();
            fixture.showTab();

            const hidden = fixture.keepsPageWhenHidden ? "keptHidden" : "unloaded";
            expect(reported).toEqual([
                { page: hidden, read: hidden },
                { page: "shown", read: "shown" },
            ]);
        });

        it("reports nothing to a listener that was disposed", () => {
            const fixture = open();
            const reported: PageVisibility[] = [];
            fixture.report.onDidChange((page) => reported.push(page)).dispose();

            fixture.hideTab();

            expect(reported).toEqual([]);
        });
    });
}
