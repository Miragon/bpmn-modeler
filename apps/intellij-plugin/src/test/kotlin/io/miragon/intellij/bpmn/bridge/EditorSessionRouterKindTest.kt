package io.miragon.intellij.bpmn.bridge

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.intellij.testFramework.PlatformTestUtil
import com.intellij.testFramework.junit5.RunInEdt
import com.intellij.testFramework.junit5.TestApplication
import com.intellij.testFramework.junit5.fixture.tempPathFixture
import io.miragon.intellij.bpmn.CoreSession
import io.miragon.intellij.bpmn.ModelerKind
import io.miragon.intellij.bpmn.projectFixtureWithoutServicePreload
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.EnumSource
import java.nio.file.Files
import java.util.concurrent.Executor

/**
 * What [EditorSessionRouter] does for each [ModelerKind]: the editor a register
 * names, how it recognises the render that shows a host update, and what it
 * replays to a restarted bridge. The document sync itself is the same for every
 * kind and is covered by [EditorSessionRouterTest].
 */
@TestApplication
@RunInEdt(writeIntent = true)
class EditorSessionRouterKindTest {
    private val projectFixture = projectFixtureWithoutServicePreload()
    private val tempDirFixture = tempPathFixture()

    private val gson = Gson()

    private var wired: WiredBridge? = null
    private val files = mutableListOf<BpmnTestFile>()

    @AfterEach
    fun tearDown() {
        wired?.dispose()
        files.forEach { Files.deleteIfExists(it.nioPath) }
    }

    private class Open(
        val router: EditorSessionRouter,
        val session: CoreSession,
        val sessionId: Long,
        val wired: WiredBridge,
        val scheduler: DeterministicScheduler,
        val posted: MutableList<String>,
        val registerParams: JsonObject,
    )

    private fun parse(line: String): JsonObject = gson.fromJson(line, JsonObject::class.java)

    private fun fileNameOf(kind: ModelerKind) =
        when (kind) {
            ModelerKind.BPMN -> "process.bpmn"
            ModelerKind.DMN -> "decision.dmn"
        }

    /** Opens a session of [kind] over a real Document and drains its `session/register` frame. */
    private fun open(kind: ModelerKind): Open {
        val project = projectFixture.get()
        val file = createBpmnFile(tempDirFixture.get(), fileNameOf(kind), INITIAL_XML).also { files.add(it) }
        val wired = wireChannel().also { this.wired = it }
        val scheduler = DeterministicScheduler()
        val router =
            EditorSessionRouter(
                bridgeDeps(project, wired.channel, wired.handlers),
                NO_REPLICATED_STATE,
                scheduler,
                ::readDocumentTextInReadAction,
                reloadExecutor = Executor(Runnable::run),
            ) { emptyList() }
        router.register()
        val posted = mutableListOf<String>()
        val session = CoreSession(file.file.url, file.file, project, kind) { posted.add(it) }
        router.registerSession(session)
        val register = parse(wired.fake.nextFrame())
        assertEquals("session/register", register.get("method").asString)
        val params = register.getAsJsonObject("params")
        return Open(router, session, params.get("sessionId").asLong, wired, scheduler, posted, params)
    }

    /** An external edit the router has sent to the bridge, so a host update awaits the webview. */
    private fun Open.editExternally(content: String) {
        router.notifyDocumentChanged(session) { content }
        scheduler.runPending()
        PlatformTestUtil.dispatchAllInvocationEventsInIdeEventQueue()
        parse(wired.fake.nextFrame()) // drain document/didChange
    }

    private fun Open.deliverRender(kind: ModelerKind, content: String, documentRevision: Long) {
        val params =
            wired.channel.gson
                .toJsonTree(
                    mapOf(
                        "editorId" to session.editorId,
                        "sessionId" to sessionId,
                        "message" to
                            mapOf(
                                "type" to kind.fileQueryType,
                                "content" to content,
                                "documentRevision" to documentRevision,
                            ),
                    ),
                ).asJsonObject
        wired.handlers.dispatch("editor/postMessage", params, null)
    }

    private fun syncCommand(content: String, documentRevision: Long): String =
        "{\"type\":\"SyncDocumentCommand\",\"content\":${gson.toJson(content)},\"documentRevision\":$documentRevision}"

    private fun JsonObject.frameLabel(): String =
        getAsJsonObject("params").getAsJsonObject("message")?.get("type")?.asString ?: get("method").asString

    @ParameterizedTest
    @EnumSource(ModelerKind::class)
    fun `registers the session under the name of its kind`(kind: ModelerKind) {
        val opened = open(kind)

        assertEquals(kind.wireName, opened.registerParams.get("kind").asString)
    }

    @ParameterizedTest
    @EnumSource(ModelerKind::class)
    fun `a render of its kind acknowledges the host update it shows, so the page's next sync passes`(kind: ModelerKind) {
        val opened = open(kind)
        opened.editExternally(EDITED_XML)

        opened.deliverRender(kind, EDITED_XML, documentRevision = 1)
        opened.router.forwardWebviewMessage(opened.session, syncCommand("<edited/>", 1))

        val forwarded = parse(opened.wired.fake.nextFrame())
        assertEquals("webview/message", forwarded.get("method").asString)
        assertEquals(
            "<edited/>",
            forwarded.getAsJsonObject("params").getAsJsonObject("message").get("content").asString,
        )
    }

    @ParameterizedTest
    @EnumSource(ModelerKind::class)
    fun `a render older than the host's document is not shown`(kind: ModelerKind) {
        val opened = open(kind)
        opened.editExternally(EDITED_XML)

        opened.deliverRender(kind, INITIAL_XML, documentRevision = 0)

        assertTrue(opened.posted.isEmpty(), "the page would render over the newer document: ${opened.posted}")
    }

    @ParameterizedTest
    @EnumSource(ModelerKind::class)
    fun `a respawn replay asks the page of its kind for what that kind needs`(kind: ModelerKind) {
        val opened = open(kind)

        opened.router.reregisterLiveSessions()

        val frames = List(1 + kind.stateRequests.size) { parse(opened.wired.fake.nextFrame()) }
        assertEquals(
            listOf("session/register") + kind.stateRequests.map { Regex(""""type":"(\w+)"""").find(it)!!.groupValues[1] },
            frames.map { it.frameLabel() },
        )
        frames.forEach { assertEquals(opened.sessionId, it.getAsJsonObject("params").get("sessionId").asLong) }
        opened.wired.fake.expectNoFrame()
    }

    @Test
    fun `a DMN page is never asked for a lint config`() {
        val opened = open(ModelerKind.DMN)

        opened.router.reregisterLiveSessions()

        val labels = List(3) { parse(opened.wired.fake.nextFrame()).frameLabel() }
        assertEquals(listOf("session/register", "GetDmnModelerSettingCommand", "GetDmnFileCommand"), labels)
        opened.wired.fake.expectNoFrame()
    }

    @Test
    fun `a respawn replays to each open session the requests of its own kind`() {
        val project = projectFixture.get()
        val wired = wireChannel().also { this.wired = it }
        val router =
            EditorSessionRouter(
                bridgeDeps(project, wired.channel, wired.handlers),
                NO_REPLICATED_STATE,
                DeterministicScheduler(),
                ::readDocumentTextInReadAction,
                reloadExecutor = Executor(Runnable::run),
            ) { emptyList() }
        router.register()
        val editorIds =
            ModelerKind.entries.associateWith { kind ->
                val file = createBpmnFile(tempDirFixture.get(), fileNameOf(kind), INITIAL_XML).also { files.add(it) }
                val session = CoreSession(file.file.url, file.file, project, kind) {}
                router.registerSession(session)
                parse(wired.fake.nextFrame()) // drain session/register
                session.editorId
            }

        router.reregisterLiveSessions()

        val replayed =
            List(ModelerKind.entries.sumOf { 1 + it.stateRequests.size }) { parse(wired.fake.nextFrame()) }
                .groupBy({ it.getAsJsonObject("params").get("editorId").asString }, { it.frameLabel() })
        assertEquals(
            mapOf(
                editorIds.getValue(ModelerKind.BPMN) to
                    listOf("session/register", "GetBpmnModelerSettingCommand", "GetBpmnFileCommand", "GetBpmnlintConfigCommand"),
                editorIds.getValue(ModelerKind.DMN) to
                    listOf("session/register", "GetDmnModelerSettingCommand", "GetDmnFileCommand"),
            ),
            replayed,
        )
        wired.fake.expectNoFrame()
    }

    private companion object {
        const val INITIAL_XML = "<definitions id=\"a\"/>\n"
        const val EDITED_XML = "<definitions id=\"b\"/>\n"
    }
}
