package dev.tverderesi.musicbee.player

internal data class FolderEntry(
  val id: String,
  val name: String,
  val mime: String?,
  val directory: Boolean,
)
internal data class FolderTrack(val entry: FolderEntry, val folder: String)

private val audioExtensions = setOf("aac", "aif", "aiff", "alac", "flac", "m4a", "mp3", "oga", "ogg", "opus", "wav", "wma")
internal const val folderScanEntryLimit = 100_000
internal const val localLibraryLimit = 2000

internal fun readableFolderSegment(name: String): Boolean =
  name.isNotBlank() && name != "." && name != ".." &&
    name.none { it == '/' || it == '\\' || it.isISOControl() }

internal class FolderScanLimit : IllegalStateException()

// Walk only the selected provider tree. Document IDs are opaque and may form a graph.
internal fun scanAudioFolder(
  root: FolderEntry,
  maxEntries: Int = folderScanEntryLimit,
  children: (String, Int) -> List<FolderEntry>,
): List<FolderTrack> {
  require(root.directory && readableFolderSegment(root.name))
  val rows = mutableListOf<FolderTrack>()
  val seen = mutableSetOf(root.id)
  val pending = java.util.ArrayDeque<Pair<FolderEntry, String>>()
  var examined = 0
  fun pushChildren(id: String, folder: String) {
    val entries = children(id, maxEntries - examined)
    if (entries.size > maxEntries - examined) throw FolderScanLimit()
    examined += entries.size
    entries.sortedWith(compareBy<FolderEntry>({ it.name.lowercase() }, { it.name }, { it.id }))
      .asReversed().forEach { pending.push(it to folder) }
  }
  pushChildren(root.id, root.name)
  while (pending.isNotEmpty()) {
    val (entry, folder) = pending.pop()
    if (!readableFolderSegment(entry.name) || !seen.add(entry.id)) continue
    if (entry.directory) {
      pushChildren(entry.id, "$folder/${entry.name}")
    } else if (entry.mime?.startsWith("audio/", ignoreCase = true) == true ||
      entry.name.substringAfterLast('.', "").lowercase() in audioExtensions) {
      if (rows.size >= localLibraryLimit) throw FolderScanLimit()
      rows.add(FolderTrack(entry, folder))
    }
  }
  return rows
}
