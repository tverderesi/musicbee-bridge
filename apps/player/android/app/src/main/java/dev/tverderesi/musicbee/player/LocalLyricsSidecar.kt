package dev.tverderesi.musicbee.player

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer

internal const val lyricsByteLimit = 256 * 1024
private const val maxFolderDepth = 64
private const val maxSiblingEntries = 20_000

internal fun findLyricsSidecar(
  root: FolderEntry,
  relativeFolder: String,
  trackId: String,
  children: (String, Int) -> List<FolderEntry>,
): String? {
  val segments = relativeFolder.split('/')
  if (!root.directory || segments.size > maxFolderDepth || segments.first() != root.name ||
    segments.any { !readableFolderSegment(it) }) return null
  var remaining = maxSiblingEntries
  fun boundedChildren(id: String): List<FolderEntry> {
    val entries = children(id, remaining)
    if (entries.size > remaining) throw FolderScanLimit()
    remaining -= entries.size
    return entries
  }
  var parent = root.id
  val seen = mutableSetOf(parent)
  for (segment in segments.drop(1)) {
    val next = boundedChildren(parent).singleOrNull { it.directory && it.name == segment } ?: return null
    if (!seen.add(next.id)) return null
    parent = next.id
  }
  val siblings = boundedChildren(parent)
  val track = siblings.singleOrNull { it.id == trackId && !it.directory } ?: return null
  if (!readableFolderSegment(track.name)) return null
  val base = track.name.substringBeforeLast('.', track.name)
  if (base.isBlank()) return null
  val lyric = siblings.singleOrNull { candidate ->
    !candidate.directory && candidate.id != track.id && readableFolderSegment(candidate.name) &&
      candidate.name.substringBeforeLast('.', "") == base &&
      candidate.name.substringAfterLast('.', "").equals("lrc", ignoreCase = true)
  }
  return lyric?.id?.takeIf { it !in seen }
}

/** Strict UTF-8, or UTF-8/UTF-16 with BOM. Read at most one byte past the allowed limit. */
internal fun readBoundedLyrics(stream: InputStream): String? {
  val output = ByteArrayOutputStream()
  val buffer = ByteArray(8192)
  while (true) {
    val count = stream.read(buffer, 0, minOf(buffer.size, lyricsByteLimit + 1 - output.size()))
    if (count < 0) break
    if (count == 0 || output.size() + count > lyricsByteLimit) return null
    output.write(buffer, 0, count)
  }
  val bytes = output.toByteArray()
  val (charset, offset) = when {
    bytes.size >= 3 && bytes[0] == 0xef.toByte() && bytes[1] == 0xbb.toByte() && bytes[2] == 0xbf.toByte() ->
      Charsets.UTF_8 to 3
    bytes.size >= 2 && bytes[0] == 0xff.toByte() && bytes[1] == 0xfe.toByte() -> Charsets.UTF_16LE to 2
    bytes.size >= 2 && bytes[0] == 0xfe.toByte() && bytes[1] == 0xff.toByte() -> Charsets.UTF_16BE to 2
    else -> Charsets.UTF_8 to 0
  }
  return try {
    charset.newDecoder().decode(ByteBuffer.wrap(bytes, offset, bytes.size - offset)).toString()
      .takeIf { it.isNotBlank() && it.none { char -> char.isISOControl() && char !in "\r\n\t" } }
  } catch (_: java.nio.charset.CharacterCodingException) { null }
}

/** No fallback to raw paths, a broader grant, another folder, or a provider search. */
internal class LocalLyricsSidecar(private val resolver: ContentResolver) {
  private val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE)

  fun read(tree: Uri, track: Uri, relativeFolder: String): String? {
    if (tree.scheme != ContentResolver.SCHEME_CONTENT || !DocumentsContract.isTreeUri(tree)) return null
    val trackId = DocumentsContract.getDocumentId(track)
    if (track != DocumentsContract.buildDocumentUriUsingTree(tree, trackId)) return null
    val rootId = DocumentsContract.getTreeDocumentId(tree)
    val rootUri = DocumentsContract.buildDocumentUriUsingTree(tree, rootId)
    val rootName = resolver.query(rootUri, columns, null, null, null)?.use { cursor ->
      if (cursor.moveToFirst() && cursor.getString(0) == rootId && cursor.getString(2) == Document.MIME_TYPE_DIR)
        cursor.getString(1)
      else null
    } ?: return null
    val lyric = findLyricsSidecar(FolderEntry(rootId, rootName, null, true), relativeFolder, trackId) { id, remaining ->
      val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
      resolver.query(children, columns, null, null, null)?.use { cursor ->
        buildList {
          var examined = 0
          while (cursor.moveToNext()) {
            if (++examined > remaining) throw FolderScanLimit()
            val childId = cursor.getString(0) ?: throw IllegalStateException("Missing document identity")
            val name = cursor.getString(1) ?: throw IllegalStateException("Missing document name")
            val mime = cursor.getString(2)
            add(FolderEntry(childId, name, mime, mime == Document.MIME_TYPE_DIR))
          }
        }
      } ?: throw IllegalStateException("Folder unavailable")
    } ?: return null
    val lyricUri = DocumentsContract.buildDocumentUriUsingTree(tree, lyric)
    return resolver.openInputStream(lyricUri)?.use(::readBoundedLyrics)
  }
}
