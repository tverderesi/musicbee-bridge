package dev.tverderesi.musicbee.player

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import com.facebook.react.bridge.Arguments

internal fun tagText(raw: String?): String? =
  raw?.trim()?.takeIf { it.isNotEmpty() && !it.equals("<unknown>", ignoreCase = true) }?.take(512)

private val positionTag = Regex("""^([0-9]{1,9})(?:\s*/\s*[0-9]{1,9})?$""")
internal fun tagPosition(raw: String?): Int? =
  raw?.trim()?.let(positionTag::matchEntire)?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it > 0 }

internal object LocalTrackMetadata {
  private val scrobbleFields = mapOf(
    "title" to MediaMetadataRetriever.METADATA_KEY_TITLE,
    "artist" to MediaMetadataRetriever.METADATA_KEY_ARTIST,
    "album" to MediaMetadataRetriever.METADATA_KEY_ALBUM,
  )
  private val textFields = scrobbleFields + mapOf(
    "albumArtist" to MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST,
    "genre" to MediaMetadataRetriever.METADATA_KEY_GENRE,
    "composer" to MediaMetadataRetriever.METADATA_KEY_COMPOSER,
  )
  private val positionFields = mapOf(
    "track" to MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER,
    "disc" to MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER,
  )

  fun read(context: Context, uri: Uri, requireScrobbleTags: Boolean) = MediaMetadataRetriever().let { reader ->
    try {
      reader.setDataSource(context, uri)
      val fields = if (requireScrobbleTags) scrobbleFields else textFields
      val text = fields.mapNotNull { (key, nativeKey) ->
        tagText(reader.extractMetadata(nativeKey))?.let { key to it }
      }.toMap()
      if (requireScrobbleTags && (!text.containsKey("title") || !text.containsKey("artist"))) null
      else {
        val positions = if (requireScrobbleTags) emptyList() else positionFields.mapNotNull { (key, nativeKey) ->
          tagPosition(reader.extractMetadata(nativeKey))?.let { key to it }
        }
        if (text.isEmpty() && positions.isEmpty()) null
        else Arguments.createMap().apply {
          text.forEach { (key, value) -> putString(key, value) }
          positions.forEach { (key, value) -> putInt(key, value) }
        }
      }
    } finally {
      reader.release()
    }
  }
}
