/*
 * Browser-side DMN harvest driver. Paste into the dmn-webview dev page console
 * (yarn workspace @miragon/dmn-modeler-webview serve) — or run via Playwright
 * `browser_evaluate` — after a DMN diagram with at least one decision table has
 * loaded. It relies on the dev-only recorder wired per view in
 * apps/dmn-webview/src/main.ts, which exposes `window.__injector` (the
 * last-initialised view's DI container) and `window.__harvested` (the shared Set
 * of every template passed to translate()).
 *
 * dmn-js is a multi-view Manager: each view (DRD, decision table, literal
 * expression, boxed expression) is its own diagram-js/inferno app. The recorder
 * on any view exposes that view's injector; `injector.get("_parent")` is the
 * shared Manager, which owns `getViews()` / `open(view)`. This driver walks every
 * view, opening each and exercising its surfaces so the labels render and land in
 * `window.__harvested`.
 *
 * When it settles, add `JSON.stringify([...window.__harvested])` to
 * tools/harvested-dmn.json with tools/record-harvest.mjs and run
 * tools/build-overlay.mjs --write. See tools/README.md.
 *
 * Coverage is deliberately broad but not proven-exhaustive. A record only grows
 * (record-harvest.mjs keeps the keys it holds), so a gap here never drops a key;
 * a string no run reaches stays invisible to coverage.spec.ts.
 */
/* global window, document, setTimeout, Event */
window.__harvestDrainDmn = async function harvestDrainDmn() {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const guard = (fn) => {
        try {
            return fn();
        } catch {
            /* keep draining */
        }
    };
    const guardAsync = async (fn) => {
        try {
            return await fn();
        } catch {
            /* keep draining */
        }
    };

    const manager = window.__injector.get("_parent");
    const views = manager.getViews();

    // Expand every properties-panel / collapsible group so labels render — the
    // panel translates during render, not at getGroups() time (as in the BPMN
    // drain). Also clicks any dmn-js collapsible headers (decision-table
    // annotations, DRD groups).
    const expandPanels = async () => {
        for (let pass = 0; pass < 10; pass++) {
            const headers = [...document.querySelectorAll(".bio-properties-panel-group-header")];
            let clicked = 0;
            for (const h of headers) {
                const entries = h.parentElement?.querySelector(
                    ".bio-properties-panel-group-entries",
                );
                if (entries && !entries.classList.contains("open")) {
                    h.click();
                    clicked++;
                }
            }
            await sleep(45);
            if (!clicked) break;
        }
        for (const li of document.querySelectorAll(
            ".bio-properties-panel-collapsible-entry-header",
        )) {
            guard(() => li.click());
        }
    };

    // ── DRD view ─────────────────────────────────────────────────────────────
    const drainDrd = async (viewer) => {
        const inj = viewer.get.bind(viewer);
        const er = inj("elementRegistry");
        const selection = inj("selection");
        const palette = guard(() => inj("palette"));
        const contextPad = guard(() => inj("contextPad"));
        const popupMenu = guard(() => inj("popupMenu"));

        guard(() => palette?.getEntries?.());

        const elements = er.getAll().filter((e) => e.type !== "label" && e.parent);
        for (const el of elements) {
            guard(() => contextPad?.getEntries?.(el));
            guard(() => selection.select(el));
            await sleep(60);
            await expandPanels();
            for (const provider of ["dmn-replace", "dmn-create"]) {
                guard(() => {
                    if (popupMenu?.isEmpty?.(el, provider) === false) {
                        popupMenu.open(el, provider, { x: 200, y: 200 });
                        popupMenu.close();
                    }
                });
            }
        }
    };

    // ── Decision-table view ──────────────────────────────────────────────────
    const drainDecisionTable = async (viewer) => {
        const inj = viewer.get.bind(viewer);
        const sheet = guard(() => inj("sheet"));
        const editorActions = guard(() => inj("editorActions"));
        const contextMenu = guard(() => inj("contextMenu"));

        // Add a rule / input / output so their controls and menu entries render.
        for (const action of ["addRule", "addInput", "addOutput"]) {
            guard(() => editorActions?.trigger?.(action));
            await sleep(60);
        }

        // Open the cell context menu on the first rule cell, an input header and
        // an output header so their entries (add/remove rule, add/remove
        // column, …) render.
        const openContextMenu = (selector) =>
            guard(() => {
                const cell = document.querySelector(selector);
                if (!cell) return;
                const rect = cell.getBoundingClientRect();
                contextMenu?.open?.(
                    { x: rect.left + 4, y: rect.top + 4 },
                    { contextMenuType: "context-menu" },
                );
            });
        openContextMenu("[data-element-id] .rule-index, .dmn-decision-table-container td");
        openContextMenu(".input-cell, th.input-cell");
        openContextMenu(".output-cell, th.output-cell");
        guard(() => contextMenu?.close?.());

        // Click the hit-policy control and the editable header cells so the
        // hit-policy dropdown, type-ref and expression-language editors render.
        for (const selector of [
            ".hit-policy",
            ".dmn-icon-edit",
            ".input-editor",
            ".output-editor",
            "th.input-cell",
            "th.output-cell",
            ".decision-table-name",
        ]) {
            for (const node of document.querySelectorAll(selector)) {
                guard(() => node.click());
                await sleep(40);
            }
        }
        guard(() => sheet?.getRoot?.());
        await expandPanels();
        await drainTypedCells(inj);
    };

    // Retype the first input and output to each type with a simple editor, so the
    // header renders the type's name, then open each editor and enter an invalid
    // value: dmn-js translates its validation messages only when one shows.
    const drainTypedCells = async (inj) => {
        const modeling = guard(() => inj("modeling"));
        const table = guard(() => inj("sheet").getRoot().businessObject);
        const input = table?.input?.[0];
        const output = table?.output?.[0];
        const rule = table?.rule?.[0];
        if (!modeling || !input || !output || !rule) return;

        const openSimpleEditor = async (cellId) => {
            const cell = document.querySelector(`td[data-element-id="${cellId}"]`);
            if (!cell) return;
            cell.click();
            await sleep(60);
            document.querySelector(".simple-mode-button")?.click();
            await sleep(120);
            for (const field of document.querySelectorAll(".context-menu input.dms-input")) {
                field.value = "x";
                field.dispatchEvent(new Event("input", { bubbles: true }));
                await sleep(40);
            }
            guard(() => inj("contextMenu").close());
            await sleep(60);
        };

        for (const typeRef of [
            "time",
            "date",
            "dateTime",
            "dayTimeDuration",
            "yearMonthDuration",
        ]) {
            guard(() => modeling.editInputExpressionTypeRef(input.inputExpression, typeRef));
            guard(() => modeling.editOutputTypeRef(output, typeRef));
            await sleep(80);
            await openSimpleEditor(rule.inputEntry?.[0]?.id);
            await openSimpleEditor(rule.outputEntry?.[0]?.id);
        }
    };

    // ── Literal / boxed expression views ─────────────────────────────────────
    const drainExpression = async () => {
        // Rendered labels harvest on open; nudge the editable fields so the
        // variable-name / expression-language / textarea labels render too.
        for (const node of document.querySelectorAll(
            "textarea, .variable-name, .dms-input, .literal-expression-name, [contenteditable]",
        )) {
            guard(() => node.focus?.());
            guard(() => node.click?.());
            await sleep(30);
        }
        await expandPanels();
    };

    // ── Simulation (@emaarco/dmn-js-simulation) ──────────────────────────────
    // The result line translates only what a run shows, so the table runs once
    // per outcome: matches under several hit policies, the policy warnings, a
    // miss. The simulation starts off and evaluates as its inputs change, so each
    // view switches it on and a run is an input event on its first field. The DRD
    // panel mounts only for a DRD with a decision and input data.
    const drainSimulation = async () => {
        const tableView = manager.getViews().find((view) => view.type === "decisionTable");
        if (!tableView) return;
        await guardAsync(() => manager.open(tableView));
        await sleep(200);
        const table = manager.getActiveViewer();
        guard(() => table.get("dmnSimulation").toggle(true));
        await sleep(150);
        const modeling = guard(() => table.get("modeling"));
        const editorActions = guard(() => table.get("editorActions"));
        const decisionTable = guard(() => table.get("sheet").getRoot().businessObject);
        if (!modeling || !decisionTable) return;

        // A column of literals turns its field into a select, which listens for change.
        const run = async () => {
            const field = document.querySelector(".dmn-sim .dmn-sim-input");
            field?.dispatchEvent(new Event("input", { bubbles: true }));
            field?.dispatchEvent(new Event("change", { bubbles: true }));
            await sleep(300);
        };
        const editRules = (inputText, outputText) => {
            decisionTable.rule.forEach((rule, index) => {
                rule.inputEntry.forEach((entry) =>
                    guard(() => modeling.editCell(entry, inputText)),
                );
                rule.outputEntry.forEach((entry) =>
                    guard(() => modeling.editCell(entry, outputText(index))),
                );
            });
        };

        for (const input of decisionTable.input) {
            guard(() => modeling.editInputExpressionTypeRef(input.inputExpression, "string"));
        }
        while (decisionTable.rule.length < 2) {
            guard(() => editorActions.trigger("addRule"));
            await sleep(60);
        }
        // Catch-all rules with different outputs: every policy matches them all.
        // Each policy also renders its own explanation as the hit-policy tooltip.
        editRules("", (index) => `"out${index}"`);
        for (const [hitPolicy, aggregation] of [
            ["UNIQUE"],
            ["FIRST"],
            ["PRIORITY"],
            ["ANY"],
            ["COLLECT"],
            ["COLLECT", "SUM"],
            ["COLLECT", "MIN"],
            ["COLLECT", "MAX"],
            ["COLLECT", "COUNT"],
            ["RULE ORDER"],
            ["OUTPUT ORDER"],
        ]) {
            guard(() => modeling.editHitPolicy(hitPolicy, aggregation));
            await sleep(80);
            await run();
        }
        // A duration input renders the amount field and the unit names, but only
        // while its column holds no literal: literals turn it into a dropdown.
        guard(() =>
            modeling.editInputExpressionTypeRef(
                decisionTable.input[0].inputExpression,
                "dayTimeDuration",
            ),
        );
        await sleep(120);
        editRules('"never"', (index) => `"out${index}"`);
        guard(() => modeling.editHitPolicy("UNIQUE", undefined));
        await sleep(80);
        await run();

        const drdView = manager.getViews().find((view) => view.type === "drd");
        if (!drdView) return;
        await guardAsync(() => manager.open(drdView));
        await sleep(200);
        const drd = manager.getActiveViewer();
        const elementFactory = guard(() => drd.get("elementFactory"));
        const drdModeling = guard(() => drd.get("modeling"));
        const root = guard(() => drd.get("canvas").getRootElement());
        if (!elementFactory || !drdModeling || !root) return;
        guard(() =>
            drdModeling.createShape(
                elementFactory.createShape({ type: "dmn:InputData" }),
                { x: 120, y: 420 },
                root,
            ),
        );
        guard(() =>
            drdModeling.createShape(
                elementFactory.createShape({ type: "dmn:Decision" }),
                { x: 420, y: 420 },
                root,
            ),
        );
        const saved = await guardAsync(() => manager.saveXML());
        if (!saved) return;
        await guardAsync(() => manager.importXML(saved.xml));
        await sleep(300);
        const reimportedDrd = manager.getViews().find((view) => view.type === "drd");
        if (reimportedDrd) await guardAsync(() => manager.open(reimportedDrd));
        await sleep(300);
        guard(() => manager.getActiveViewer().get("dmnSimulation").toggle(true));
        await sleep(150);
        document
            .querySelector(".dmn-sim-decision-requirements-diagram-panel .dmn-sim-input")
            ?.dispatchEvent(new Event("input", { bubbles: true }));
        await sleep(300);
    };

    for (const view of views) {
        await guardAsync(() => manager.open(view));
        await sleep(200);
        const viewer = manager.getActiveViewer();
        if (!viewer) continue;
        if (view.type === "drd") await drainDrd(viewer);
        else if (view.type === "decisionTable") await drainDecisionTable(viewer);
        else await drainExpression();
    }
    await drainSimulation();

    return window.__harvested.size;
};
