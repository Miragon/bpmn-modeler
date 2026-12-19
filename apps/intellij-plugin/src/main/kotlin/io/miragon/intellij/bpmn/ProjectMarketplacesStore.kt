package io.miragon.intellij.bpmn

import com.intellij.ide.util.PropertiesComponent
import com.intellij.openapi.components.Service
import com.intellij.openapi.project.Project

/**
 * Project-level persistence for template-marketplace registrations, the IntelliJ
 * analogue of VS Code's Workspace-scoped `miragon.bpmnModeler.marketplaces`.
 *
 * Backed by the *project* [PropertiesComponent], which is a namespace distinct
 * from the application one [ModelerSettingsStore] uses — so the same key holds a
 * separate per-project list. Registrations added via Tools ▸ Add Template
 * Marketplace land here (per project), while the app-level list stays the
 * "all my projects" set; [merged] is the union the core actually fetches.
 *
 * Persists to `workspace.xml` (per-user, gitignored) — not team-shareable; a
 * `PersistentStateComponent` with `.idea/` storage is a possible follow-up.
 */
@Service(Service.Level.PROJECT)
class ProjectMarketplacesStore(private val project: Project) {
    private val props get() = PropertiesComponent.getInstance(project)

    // The bridge reader thread adds and the EDT removes; each read-modify-write holds it.
    private val writeLock = Any()

    /** The project-level registrations only (excludes the app-level list). */
    fun list(): List<String> = props.getList(MARKETPLACES) ?: emptyList()

    /**
     * Appends a registration unless this list holds it. Whether an add registers
     * anything, given the app-level list, is the core's decision.
     */
    fun add(location: String) {
        synchronized(writeLock) {
            val current = list()
            if (current.contains(location)) return
            props.setList(MARKETPLACES, current + location)
        }
    }

    /**
     * Unregisters the given locations from this project's list, backing the
     * per-project side of Tools ▸ Remove Template Marketplace. A location that
     * only lives in the app-level list is silently absent here — the caller
     * removes it from [ModelerSettingsStore] separately.
     */
    fun remove(locations: Collection<String>) {
        val removeSet = locations.toSet()
        synchronized(writeLock) {
            val current = list()
            val remaining = current.filterNot { it in removeSet }
            if (remaining.size != current.size) {
                props.setList(MARKETPLACES, remaining)
            }
        }
    }

    /**
     * The union the core fetches: the app-level list first (shared across
     * projects), then this project's own entries. Deduped so an entry present in
     * both scopes is fetched once.
     */
    fun merged(): List<String> {
        val app = ModelerSettingsStore.getInstance().current().marketplaces
        return (app + list()).distinct()
    }

    companion object {
        fun getInstance(project: Project): ProjectMarketplacesStore =
            project.getService(ProjectMarketplacesStore::class.java)

        // Same key as the app-level store; the project PropertiesComponent is a
        // separate namespace, so there is no collision.
        private const val MARKETPLACES = "miragon.bpmnModeler.marketplaces"
    }
}
