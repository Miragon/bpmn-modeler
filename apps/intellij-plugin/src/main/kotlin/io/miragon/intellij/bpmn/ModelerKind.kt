package io.miragon.intellij.bpmn

/**
 * The modeler editors the plugin opens a file in. The kind names the editor a
 * `session/register` asks the core to run, and holds what the host does
 * differently for each: which files it opens and what a restarted bridge has
 * to be told again.
 */
enum class ModelerKind(
    /** The name `session/register` carries; the bridge's `EDITOR_KINDS` lists the same. */
    val wireName: String,
    /** What the editor's tab and its failure texts call the modeler. */
    val displayName: String,
    private val fileSuffixes: List<String>,
    /** The type of the query the core renders the document into the page with. */
    val fileQueryType: String,
    /**
     * The commands the page sends to ask for its state, as raw frames, in the
     * order a restarted bridge needs them: the settings before the file.
     */
    val stateRequests: List<String>,
) {
    BPMN(
        "bpmn",
        "BPMN",
        listOf(".bpmn", ".bpmn20.xml"),
        "BpmnFileQuery",
        listOf(
            "{\"type\":\"GetBpmnModelerSettingCommand\"}",
            "{\"type\":\"GetBpmnFileCommand\"}",
            // A replayed render does not make the page ask for the lint config again.
            "{\"type\":\"GetBpmnlintConfigCommand\"}",
        ),
    ),
    DMN(
        "dmn",
        "DMN",
        listOf(".dmn"),
        "DmnFileQuery",
        listOf(
            "{\"type\":\"GetDmnModelerSettingCommand\"}",
            "{\"type\":\"GetDmnFileCommand\"}",
        ),
    ),
    ;

    fun opens(fileName: String): Boolean = fileSuffixes.any { fileName.endsWith(it, ignoreCase = true) }
}
