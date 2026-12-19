package io.miragon.intellij.bpmn

import com.intellij.ide.util.PropertiesComponent
import com.intellij.testFramework.junit5.TestApplication
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

@TestApplication
class ProjectMarketplacesStoreTest {
    private val projectFixture = projectFixtureWithoutServicePreload()

    private val store get() = ProjectMarketplacesStore.getInstance(projectFixture.get())

    @BeforeEach
    @AfterEach
    fun clearProjectMarketplaces() {
        PropertiesComponent.getInstance(projectFixture.get()).setList(MARKETPLACES_KEY, null)
    }

    @Test
    fun `keeps every add and remove that run at once`() {
        val seeded = (0 until WRITES_PER_THREAD).map { "https://seeded-$it" }
        seeded.forEach(store::add)
        val added = (0 until ADDING_THREADS).flatMap { t -> (0 until WRITES_PER_THREAD).map { "https://added-$t-$it" } }
        val start = CyclicBarrier(ADDING_THREADS + 1)

        fun startTogether(writes: () -> Unit) =
            thread {
                start.await()
                writes()
            }
        val adders = added.chunked(WRITES_PER_THREAD).map { locations -> startTogether { locations.forEach(store::add) } }
        val remover = startTogether { seeded.forEach { store.remove(listOf(it)) } }
        (adders + remover).forEach { it.join(TimeUnit.SECONDS.toMillis(JOIN_TIMEOUT_SECONDS)) }

        assertEquals(added.toSet(), store.list().toSet())
    }

    private companion object {
        const val MARKETPLACES_KEY = "miragon.bpmnModeler.marketplaces"
        const val ADDING_THREADS = 4
        const val WRITES_PER_THREAD = 200
        const val JOIN_TIMEOUT_SECONDS = 30L
    }
}
