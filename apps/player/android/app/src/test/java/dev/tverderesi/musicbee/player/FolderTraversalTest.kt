package dev.tverderesi.musicbee.player

import org.junit.Assert.assertEquals
import org.junit.Test

class FolderTraversalTest {
  private fun dir(id: String, name: String) = FolderEntry(id, name, null, true)
  private fun file(id: String, name: String, mime: String? = null) = FolderEntry(id, name, mime, false)

  @Test
  fun importsNestedAudioInStableOrderAndIgnoresAliasesNonAudioAndInvalidNames() {
    val read = mutableListOf<String>()
    val fixtures = mapOf(
      "root" to listOf(file("2", "Z.MP3"), dir("a", "A"), dir("ungranted", "../Elsewhere"), file("memo", "notes.txt")),
      "a" to listOf(file("1", "one.FLAC"), dir("root", "Cycle"), file("2", "another.mp3"), dir("b", "B")),
      "b" to listOf(file("3", "track", "audio/aac")),
    )
    val tracks = scanAudioFolder(dir("root", "Library")) { id, _ ->
      read.add(id)
      fixtures.getValue(id)
    }
    assertEquals(listOf("root", "a", "b"), read)
    assertEquals(listOf("2" to "Library/A", "3" to "Library/A/B", "1" to "Library/A"), tracks.map { it.entry.id to it.folder })
  }

  @Test
  fun permitsAnEmptyFolder() {
    assertEquals(emptyList<FolderTrack>(), scanAudioFolder(dir("root", "Music")) { _, _ -> emptyList() })
  }

  @Test(expected = FolderScanLimit::class)
  fun rejectsTheEntireScanIfEntryBudgetIsExceeded() {
    scanAudioFolder(dir("root", "Music"), 2) { id, _ ->
      if (id == "root") listOf(file("1", "First.mp3"), dir("a", "Second")) else listOf(file("2", "Also.mp3"))
    }
  }
}
