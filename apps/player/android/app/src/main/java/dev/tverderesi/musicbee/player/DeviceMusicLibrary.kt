package dev.tverderesi.musicbee.player

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import java.util.UUID

/** Opt-in read-only access to Android's music index. No filesystem walks or writes. */
internal class DeviceMusicLibrary(private val context: Context) {
  private val prefs = context.getSharedPreferences("musicbee-device-library", Context.MODE_PRIVATE)

  data class Track(
    val id: String,
    val uri: Uri,
    val title: String,
    val displayName: String,
    val artist: String?,
    val album: String?,
    val folder: String?,
    val bytes: Long?,
  )

  fun canRead(): Boolean {
    val permission = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO
      else Manifest.permission.READ_EXTERNAL_STORAGE
    return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
  }

  fun isEnabled(): Boolean = prefs.getBoolean("enabled", false)
  fun setEnabled(enabled: Boolean) { prefs.edit().putBoolean("enabled", enabled).apply() }

  /** Run on a background thread. A denied or revoked grant never yields a partial library. */
  fun query(): List<Track> {
    if (!canRead()) throw SecurityException("Music and audio access was not granted")
    val modern = Build.VERSION.SDK_INT >= 29
    val collection = if (modern) MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
      else MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    val projection = CORE_COLUMNS + if (modern) listOf(
      MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.VOLUME_NAME,
    ) else emptyList()
    val selection = if (modern)
      "${MediaStore.Audio.AudioColumns.IS_MUSIC} != 0 AND ${MediaStore.MediaColumns.IS_PENDING} = 0"
    else "${MediaStore.Audio.AudioColumns.IS_MUSIC} != 0"
    val tracks = linkedMapOf<String, Track>()
    val collectionsByVolume = mutableMapOf<String, Uri>()
    val resolver = context.contentResolver

    checkNotNull(resolver.query(collection, projection.toTypedArray(), selection, null, null)) {
      "Android music index is unavailable"
    }.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
      val titleIndex = cursor.getColumnIndexOrThrow(MediaStore.Audio.AudioColumns.TITLE)
      val artistIndex = cursor.getColumnIndexOrThrow(MediaStore.Audio.AudioColumns.ARTIST)
      val albumIndex = cursor.getColumnIndexOrThrow(MediaStore.Audio.AudioColumns.ALBUM)
      val nameIndex = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
      val sizeIndex = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
      val dateIndex = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_ADDED)
      val folderIndex = cursor.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH)
      val volumeIndex = cursor.getColumnIndex(MediaStore.MediaColumns.VOLUME_NAME)
      while (cursor.moveToNext()) {
        val mediaId = cursor.getLong(idIndex)
        val name = cleanTag(cursor.getString(nameIndex)) ?: continue
        val volume = if (volumeIndex >= 0) cleanTag(cursor.getString(volumeIndex)) else null
        if (modern && volume == null) continue
        val concreteCollection = if (volume == null) collection else
          collectionsByVolume.getOrPut(volume) { MediaStore.Audio.Media.getContentUri(volume) }
        val uri = ContentUris.withAppendedId(concreteCollection, mediaId)
        // Stable across refreshes, opaque to JS, and not shared across storage volumes.
        val id = "device-" + UUID.nameUUIDFromBytes(
          "$uri:${cursor.getLong(dateIndex)}".toByteArray(Charsets.UTF_8),
        ).toString()
        tracks[id] = Track(
          id, uri, cleanTag(cursor.getString(titleIndex)) ?: name, name,
          cleanTag(cursor.getString(artistIndex)), cleanTag(cursor.getString(albumIndex)),
          if (folderIndex >= 0) cleanFolder(cursor.getString(folderIndex)) else null,
          cursor.getLong(sizeIndex).takeIf { it > 0 },
        )
      }
    }
    if (!canRead()) throw SecurityException("Music and audio access was revoked")
    return tracks.values.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { track: Track -> track.title }
      .thenBy { it.id })
  }

  companion object {
    private val CORE_COLUMNS = listOf(
      MediaStore.Audio.Media._ID,
      MediaStore.Audio.AudioColumns.TITLE,
      MediaStore.Audio.AudioColumns.ARTIST,
      MediaStore.Audio.AudioColumns.ALBUM,
      MediaStore.MediaColumns.DISPLAY_NAME,
      MediaStore.MediaColumns.SIZE,
      MediaStore.MediaColumns.DATE_ADDED,
    )

    private fun cleanTag(value: String?): String? =
      value?.trim()?.takeIf { it.isNotEmpty() && it != MediaStore.UNKNOWN_STRING }?.take(512)

    private fun cleanFolder(value: String?): String? =
      cleanTag(value)?.trimEnd('/')?.takeIf {
        it.isNotBlank() && !it.startsWith('/') && !it.contains('\\') &&
          it.split('/').none { part -> part == "." || part == ".." }
      }
  }
}
