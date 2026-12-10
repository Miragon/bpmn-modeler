import { afterEach, describe, expect, it, vi } from "vitest";

import type { LostEditReport } from "../domain/lostEdit";
import { createReporter } from "./reporting";

const REPORT: LostEditReport = {
    warning:
        'Dropped "Ship it" typed into the label of Task_1: the re-imported diagram changed that label',
    edit: "labelEdit",
    reason: "outsideChange",
    elementId: "Task_1",
    elementName: "Check order",
    text: "Ship it",
};

describe("a reporter's lost edit", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("goes to the lost-edit sink instead of the warning sink, and to the console", () => {
        const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const lost: LostEditReport[] = [];
        const warnings: string[] = [];

        createReporter({
            onWarning: (message) => warnings.push(message),
            onEditLost: (report) => lost.push(report),
        }).reportLostEdit(REPORT);

        expect({ lost, warnings, console: consoleWarn.mock.calls }).toEqual({
            lost: [REPORT],
            warnings: [],
            console: [[REPORT.warning]],
        });
    });

    it("goes to the warning sink as its line without a lost-edit sink", () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const warnings: string[] = [];

        createReporter({ onWarning: (message) => warnings.push(message) }).reportLostEdit(REPORT);

        expect(warnings).toEqual([REPORT.warning]);
    });
});
