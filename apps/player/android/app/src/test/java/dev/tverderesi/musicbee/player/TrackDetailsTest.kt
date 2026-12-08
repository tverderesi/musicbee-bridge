package dev.tverderesi.musicbee.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TrackDetailsTest {
  private fun dir(id: String, name: String) = FolderEntry(id, name, null, true)
  private fun file(id: String, name: String) = FolderEntry(id, name, null, false)
  private val root = dir("root", "Music")
  private val title = "Björk — Jóga"
  private val lrc = "[00:12.34]$title\n[00:20]Another line"

  @Test fun matchesExactBasenameInsideTheProvenParentOnly() {
    val entries = mapOf(
      "root" to listOf(dir("album", "Album"), dir("other", "Other")),
      "album" to listOf(file("song", "01.Björk.FLAC"), file("lyrics", "01.Björk.LRC"), file("lower", "01.björk.lrc")),
      "other" to listOf(file("wrong", "01.Björk.lrc")),
    )
    val queried = mutableListOf<String>()
    fun lyrics(folder: String) = findLyricsSidecar(root, folder, "song") { path, _ ->
      queried += path
      entries.getValue(path)
    }
    assertEquals("lyrics", lyrics("Music/Album"))
    assertEquals(listOf("root", "album"), queried)
    assertNull(lyrics("Music/Other"))
    assertNull(lyrics("Music/../Other"))
    assertNull(lyrics("Different root/Album"))
  }

  @Test fun refusesAmbiguousFoldersOrDuplicateSidecars() {
    assertNull(findLyricsSidecar(root, "Music/Album", "song") { _, _ ->
      listOf(dir("a", "Album"), dir("b", "Album"))
    })
    assertNull(findLyricsSidecar(root, "Music", "song") { _, _ ->
      listOf(file("song", "01.FLAC"), file("a", "01.lrc"), file("b", "01.LRC"))
    })
  }

  @Test fun acceptsUnicodeLyricsAndByteOrderMarks() {
    assertEquals(lrc, readBoundedLyrics(lrc.encodeToByteArray().inputStream()))
    assertEquals(lrc, readBoundedLyrics((byteArrayOf(0xef.toByte(), 0xbb.toByte(), 0xbf.toByte()) +
      lrc.encodeToByteArray()).inputStream()))
    assertEquals(lrc, readBoundedLyrics((byteArrayOf(0xff.toByte(), 0xfe.toByte()) +
      lrc.toByteArray(Charsets.UTF_16LE)).inputStream()))
  }

  @Test fun rejectsOversizedMalformedAndNonTextLyrics() {
    assertEquals(lyricsByteLimit, readBoundedLyrics(ByteArray(lyricsByteLimit) { 97 }.inputStream())?.length)
    assertNull(readBoundedLyrics(ByteArray(lyricsByteLimit + 1) { 97 }.inputStream()))
    assertNull(readBoundedLyrics(byteArrayOf(0xc3.toByte(), 0x28).inputStream()))
    assertNull(readBoundedLyrics(byteArrayOf(65, 0, 66).inputStream()))
    assertNull(readBoundedLyrics("  ".encodeToByteArray().inputStream()))
  }

  @Test fun parsesOnlyExplicitNonPlaceholderNativeTags() {
    assertEquals(title, tagText(" $title "))
    assertNull(tagText("<Unknown>"))
    assertNull(tagText("  "))
    assertEquals(2, tagPosition("02/12"))
    assertEquals(3, tagPosition(" 3 "))
    assertNull(tagPosition("Track 3"))
    assertNull(tagPosition("0/12"))
    assertNull(tagPosition("2147483648"))
  }
}
