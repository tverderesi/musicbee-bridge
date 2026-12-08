package dev.tverderesi.musicbee.player

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.WritableArray
import java.util.concurrent.Executors

/** UI-thread adapter; only index I/O is dispatched to the worker. */
internal class DeviceMusicSource(private val context: Context, private val handler: Handler) {
  private val library = DeviceMusicLibrary(context)
  private val worker = Executors.newSingleThreadExecutor()
  private var rows = emptyMap<String, DeviceMusicLibrary.Track>()
  private var closed = false

  fun read(promise: Promise, explicit: Boolean, snapshot: () -> WritableArray) {
    if (closed) {
      promise.reject("AUDIO_SHUTDOWN", "Player is closing")
      return
    }
    if (!library.canRead()) {
      rows = emptyMap()
      if (explicit) promise.reject("MUSIC_PERMISSION", "Music and audio access was not granted")
      else promise.resolve(snapshot())
      return
    }
    if (!explicit && !library.isEnabled()) {
      promise.resolve(snapshot())
      return
    }
    worker.execute {
      val result = try { Result.success(library.query()) } catch (error: Exception) { Result.failure(error) }
      handler.post {
        if (closed) { promise.reject("AUDIO_SHUTDOWN", "Player is closing"); return@post }
        if (!library.canRead()) {
          rows = emptyMap()
          if (explicit) promise.reject("MUSIC_PERMISSION", "Music and audio access was revoked")
          else promise.resolve(snapshot())
          return@post
        }
        if (result.isFailure && explicit) {
          promise.reject("MUSIC_INDEX", "Android's local music index could not be read")
          return@post
        }
        result.getOrNull()?.let { tracks ->
          if (explicit) library.setEnabled(true)
          rows = tracks.associateBy { it.id }
        }
        promise.resolve(snapshot())
      }
    }
  }

  fun track(id: String): DeviceMusicLibrary.Track? = if (library.canRead()) rows[id] else null
  fun find(id: String): Uri? = track(id)?.uri

  fun appendTo(target: WritableArray, flacOnly: Boolean = false) {
    if (!library.canRead()) return
    for (track in rows.values) {
      if (flacOnly && (!track.displayName.endsWith(".flac", ignoreCase = true) || track.bytes == null)) continue
      target.pushMap(Arguments.createMap().apply {
        putString("id", track.id)
        putString("title", track.title)
        track.artist?.let { putString("artist", it) }
        track.album?.let { putString("album", it) }
        track.folder?.let { putString("folder", it) }
        if (flacOnly) track.bytes?.let { putDouble("bytes", it.toDouble()) }
      })
    }
  }

  // Only called with a URI already registered and currently loaded by the player.
  // Unlike MediaStore's title, this is not synthesized from a file name.
  fun readEmbeddedTags(uri: Uri, promise: Promise, stillCurrent: () -> Boolean) {
    if (closed) { promise.resolve(null); return }
    worker.execute {
      val tags = try {
        val retriever = MediaMetadataRetriever()
        try {
          fun read(key: Int) = retriever.extractMetadata(key)?.trim()
            ?.takeIf { it.isNotBlank() && it != "<unknown>" }?.take(512)
          retriever.setDataSource(context, uri)
          val title = read(MediaMetadataRetriever.METADATA_KEY_TITLE)
          val artist = read(MediaMetadataRetriever.METADATA_KEY_ARTIST)
          val album = read(MediaMetadataRetriever.METADATA_KEY_ALBUM)
          if (title == null || artist == null) null else Arguments.createMap().apply {
            putString("title", title)
            putString("artist", artist)
            album?.let { putString("album", it) }
          }
        } finally {
          retriever.release()
        }
      } catch (_: Exception) {
        null
      }
      handler.post {
        promise.resolve(if (!closed && stillCurrent()) tags else null)
      }
    }
  }

  fun readArtwork(uri: Uri, promise: Promise, stillCurrent: () -> Boolean) {
    if (closed) { promise.resolve(null); return }
    worker.execute {
      val artwork = try { TrackArtwork.read(context, uri) } catch (_: Exception) { null }
      handler.post { promise.resolve(if (!closed && stillCurrent()) artwork else null) }
    }
  }

  fun close() {
    closed = true
    rows = emptyMap()
    worker.shutdownNow()
  }
}
