package dev.tverderesi.musicbee.player

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document

internal class SafAudioFolder(private val resolver: ContentResolver) {
  private val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE)
  private fun Cursor.entry() = FolderEntry(
    requireNotNull(getString(0)), requireNotNull(getString(1)), getString(2), getString(2) == Document.MIME_TYPE_DIR,
  )

  fun tracks(tree: Uri): List<FolderTrack> {
    require(tree.scheme == ContentResolver.SCHEME_CONTENT && DocumentsContract.isTreeUri(tree))
    val rootId = DocumentsContract.getTreeDocumentId(tree)
    val rootUrl = DocumentsContract.buildDocumentUriUsingTree(tree, rootId)
    val root = requireNotNull(resolver.query(rootUrl, columns, null, null, null)).use {
      require(it.moveToFirst())
      it.entry()
    }
    require(root.id == rootId)
    return scanAudioFolder(root) { id, remaining ->
      val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
      requireNotNull(resolver.query(children, columns, null, null, null)).use { cursor ->
        buildList {
          while (cursor.moveToNext()) {
            if (size >= remaining) throw FolderScanLimit()
            add(cursor.entry())
          }
        }
      }
    }
  }
}
