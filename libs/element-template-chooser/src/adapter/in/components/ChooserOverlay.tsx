/**
 * Root Preact component for the element template chooser overlay.
 *
 * Renders a modal with a split layout: a searchable/filterable template
 * list beside (or, in a narrow container, above) a detail preview panel,
 * and a footer that holds the apply button.
 */
import { useState, useMemo, useCallback, useEffect, useRef } from "preact/hooks";
import {
    extractImplementationDetail,
    TEMPLATE_LIST_TEXTS,
    type ElementTemplateView,
    type Translate,
} from "@miragon/bpmn-modeler-types";
import { TemplateSearchIndex } from "../../../service/search";
import { CHOOSER_TEXTS } from "../../../domain/chooserTexts";
import { TemplatePreview } from "./TemplatePreview";

interface ChooserOverlayProps {
    templates: ElementTemplateView[];
    translate: Translate;
    onSelect: (template: ElementTemplateView) => void;
    onCancel: () => void;
}

/**
 * Overlay over the canvas container that presents the template chooser UI.
 *
 * @param props.templates Available element templates for the selected element.
 * @param props.onSelect Callback invoked with the chosen template.
 * @param props.onCancel Callback invoked when the user dismisses the overlay.
 */
export function ChooserOverlay({ templates, translate, onSelect, onCancel }: ChooserOverlayProps) {
    const [search, setSearch] = useState("");
    const [activeCategory, setActiveCategory] = useState<string | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [focusIndex, setFocusIndex] = useState(-1);
    const searchRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const backdropRef = useRef<HTMLDivElement>(null);

    // Extract unique categories from templates.
    const categories = useMemo(() => {
        const seen = new Map<string, string>();
        for (const t of templates) {
            if (t.category) {
                seen.set(t.category.id, t.category.name);
            }
        }
        return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
    }, [templates]);

    // Rebuild the search index only when the template set changes; querying it
    // on every keystroke is cheap.
    const searchIndex = useMemo(() => new TemplateSearchIndex(templates), [templates]);

    // Rank templates by the search query, then narrow to the active category.
    // Category filtering runs after ranking because it is UI state, not a
    // text-relevance concern.
    const filtered = useMemo(() => {
        const results = searchIndex.search(search);
        return activeCategory ? results.filter((t) => t.category?.id === activeCategory) : results;
    }, [searchIndex, search, activeCategory]);

    const selectedTemplate = useMemo(
        () => filtered.find((t) => t.id === selectedId) ?? null,
        [filtered, selectedId],
    );

    /**
     * Auto-focus the search input on mount.
     */
    useEffect(() => {
        searchRef.current?.focus();
    }, []);

    /**
     * Reset focus index when filter results change.
     *
     * Keyed on the memoized array identity, not its length: ranked search can
     * reorder results without changing the count (typing one more character),
     * which would otherwise leave the keyboard focus index pointing at a
     * different template than the highlighted one.
     */
    useEffect(() => {
        setFocusIndex(-1);
    }, [filtered]);

    // Capture phase so the host's Escape handling never sees the key, but only for
    // Escape from the chooser or from no focused element: the panel and other
    // surfaces stay usable beside the chooser and keep their own Escape.
    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            const target = e.target;
            const fromNowhere =
                !(target instanceof Element) ||
                target === document.body ||
                target === document.documentElement;
            const fromChooser = !fromNowhere && !!backdropRef.current?.contains(target);
            if (!fromNowhere && !fromChooser) return;
            e.stopPropagation();
            onCancel();
        };
        document.addEventListener("keydown", handleKey, true);
        return () => document.removeEventListener("keydown", handleKey, true);
    }, [onCancel]);

    const focusTemplateAt = useCallback(
        (index: number) => {
            setFocusIndex(index);
            setSelectedId(filtered[index]?.id ?? null);
        },
        [filtered],
    );

    // Keyboard navigation within the template list.
    const handleKeyDown = useCallback(
        (e: KeyboardEvent) => {
            if (e.key === "ArrowDown") {
                e.preventDefault();
                focusTemplateAt(Math.min(focusIndex + 1, filtered.length - 1));
            } else if (e.key === "ArrowUp") {
                e.preventDefault();
                focusTemplateAt(Math.max(focusIndex - 1, 0));
            } else if (e.key === "Enter" && selectedTemplate) {
                e.preventDefault();
                onSelect(selectedTemplate);
            }
        },
        [focusIndex, filtered.length, focusTemplateAt, selectedTemplate, onSelect],
    );

    /**
     * Scroll focused item into view.
     */
    useEffect(() => {
        if (focusIndex >= 0 && listRef.current) {
            const items = listRef.current.querySelectorAll(".etc-template-card");
            items[focusIndex]?.scrollIntoView({ block: "nearest" });
        }
    }, [focusIndex]);

    const visiblePropertyCount = (t: ElementTemplateView) =>
        t.properties.filter((p) => p.type !== "Hidden").length;

    const propertyCountLabel = (t: ElementTemplateView) => {
        const count = visiblePropertyCount(t);
        return translate(count === 1 ? CHOOSER_TEXTS.oneProperty : CHOOSER_TEXTS.manyProperties, {
            count: String(count),
        });
    };

    return (
        <div class="etc-backdrop" ref={backdropRef} onClick={onCancel}>
            <div class="etc-modal" onClick={(e) => e.stopPropagation()} onKeyDown={handleKeyDown}>
                {/* Header */}
                <div class="etc-header">
                    <h2 class="etc-title">{translate(CHOOSER_TEXTS.title)}</h2>
                    <button
                        class="etc-close-btn"
                        onClick={onCancel}
                        aria-label={translate(CHOOSER_TEXTS.close)}
                        type="button"
                    >
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                            <path d="M8 8.707l3.646 3.647.708-.708L8.707 8l3.647-3.646-.708-.708L8 7.293 4.354 3.646l-.708.708L7.293 8l-3.647 3.646.708.708L8 8.707z" />
                        </svg>
                    </button>
                </div>

                {/* Search bar */}
                <div class="etc-search-wrapper">
                    <svg
                        class="etc-search-icon"
                        width="14"
                        height="14"
                        viewBox="0 0 16 16"
                        fill="currentColor"
                    >
                        <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85zm-5.242.156a5 5 0 1 1 0-10 5 5 0 0 1 0 10z" />
                    </svg>
                    <input
                        ref={searchRef}
                        class="etc-search-input"
                        type="text"
                        placeholder={translate(CHOOSER_TEXTS.search)}
                        value={search}
                        onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
                    />
                    {search && (
                        <button
                            class="etc-search-clear"
                            onClick={() => {
                                setSearch("");
                                searchRef.current?.focus();
                            }}
                            type="button"
                            aria-label={translate(TEMPLATE_LIST_TEXTS.clearSearch)}
                        >
                            ×
                        </button>
                    )}
                </div>

                {/* Category filter chips */}
                {categories.length > 0 && (
                    <div class="etc-filters">
                        <button
                            class={`etc-chip ${activeCategory === null ? "etc-chip--active" : ""}`}
                            onClick={() => setActiveCategory(null)}
                            type="button"
                        >
                            {translate(TEMPLATE_LIST_TEXTS.allCategories)}
                        </button>
                        {categories.map((cat) => (
                            <button
                                key={cat.id}
                                class={`etc-chip ${activeCategory === cat.id ? "etc-chip--active" : ""}`}
                                onClick={() =>
                                    setActiveCategory(activeCategory === cat.id ? null : cat.id)
                                }
                                type="button"
                            >
                                {cat.name}
                            </button>
                        ))}
                    </div>
                )}

                {/* Main content: list + preview */}
                <div class="etc-body">
                    <div class="etc-list-panel" ref={listRef}>
                        {filtered.length === 0 ? (
                            <div class="etc-empty">
                                <p class="etc-empty-text">
                                    {translate(TEMPLATE_LIST_TEXTS.noTemplates)}
                                </p>
                                {search && (
                                    <p class="etc-empty-hint">
                                        {translate(TEMPLATE_LIST_TEXTS.noTemplatesHint)}
                                    </p>
                                )}
                            </div>
                        ) : (
                            filtered.map((t, idx) => (
                                <div
                                    key={t.id}
                                    class={[
                                        "etc-template-card",
                                        selectedId === t.id ? "etc-template-card--selected" : "",
                                        focusIndex === idx ? "etc-template-card--focused" : "",
                                    ]
                                        .filter(Boolean)
                                        .join(" ")}
                                    onClick={() => focusTemplateAt(idx)}
                                    onDblClick={() => onSelect(t)}
                                >
                                    <div class="etc-card-header">
                                        {t.icon?.contents ? (
                                            <img
                                                class="etc-card-icon"
                                                src={t.icon.contents}
                                                alt=""
                                            />
                                        ) : (
                                            <div class="etc-card-icon-placeholder">
                                                <svg
                                                    width="16"
                                                    height="16"
                                                    viewBox="0 0 16 16"
                                                    fill="currentColor"
                                                >
                                                    <path d="M4 0h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2zm0 1a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H4zm1 2h6v1H5V3zm0 3h6v1H5V6zm0 3h4v1H5V9z" />
                                                </svg>
                                            </div>
                                        )}
                                        <div class="etc-card-text">
                                            <span class="etc-card-name">{t.name}</span>
                                            {(() => {
                                                const impl = extractImplementationDetail(
                                                    t.properties,
                                                );
                                                return impl ? (
                                                    <span class="etc-card-impl">
                                                        {translate(impl.label)}:
                                                        <code>{impl.value}</code>
                                                    </span>
                                                ) : null;
                                            })()}
                                            {t.description && (
                                                <span class="etc-card-desc">{t.description}</span>
                                            )}
                                        </div>
                                    </div>
                                    <div class="etc-card-meta">
                                        {t.category && (
                                            <span class="etc-badge etc-badge--category">
                                                {t.category.name}
                                            </span>
                                        )}
                                        <span class="etc-badge etc-badge--props">
                                            {propertyCountLabel(t)}
                                        </span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Preview panel */}
                    <div class="etc-preview-panel">
                        {selectedTemplate ? (
                            <TemplatePreview template={selectedTemplate} translate={translate} />
                        ) : (
                            <div class="etc-preview-empty">
                                <svg
                                    width="48"
                                    height="48"
                                    viewBox="0 0 16 16"
                                    fill="currentColor"
                                    opacity="0.2"
                                >
                                    <path d="M4 0h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2zm0 1a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H4zm1 2h6v1H5V3zm0 3h6v1H5V6zm0 3h4v1H5V9z" />
                                </svg>
                                <p>{translate(CHOOSER_TEXTS.noSelection)}</p>
                            </div>
                        )}
                    </div>
                </div>

                <div class="etc-footer">
                    <button
                        class="etc-apply-btn"
                        type="button"
                        disabled={!selectedTemplate}
                        onClick={selectedTemplate ? () => onSelect(selectedTemplate) : undefined}
                    >
                        {translate(CHOOSER_TEXTS.apply)}
                    </button>
                </div>
            </div>
        </div>
    );
}
