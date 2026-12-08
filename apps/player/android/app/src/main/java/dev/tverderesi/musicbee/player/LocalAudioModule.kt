package dev.tverderesi.musicbee.player

import android.app.Activity
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

class LocalAudioModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val handler = Handler(Looper.getMainLooper())
  private val files = linkedMapOf<String, Uri>()
  private val titles = mutableMapOf<String, String>()
  private val saved = linkedSetOf<String>()
  private val prefs = context.getSharedPreferences("musicbee-local-library", 0)
  private val idsByUri = mutableMapOf<Uri, String>()
  private var previousPick: Promise? = null
  private var pendingPlayer: MediaPlayer? = null
  private var player: MediaPlayer? = null
  private var currentId: String? = null
  private var status = "empty"
  private var volume = 1f

  override fun getName() = "MusicBeeLocalAudio"

  private val events = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != PICK_AUDIO) return
      val promise = previousPick ?: return
      previousPick = null
      val tracks = Arguments.createArray()
      if (resultCode == Activity.RESULT_OK && data != null) {
        val clips = data.clipData
        val uris = if (clips == null) listOfNotNull(data.data) else
          (0 until clips.itemCount.coerceAtMost(2000)).mapNotNull { clips.getItemAt(it).uri }
        for (uri in uris.distinct()) {
          if (uri.scheme != "content") continue
          val existingId = idsByUri[uri]
          if (existingId == null && files.size >= 2000) continue
          val id = existingId ?: UUID.randomUUID().toString().also { nextId ->
            idsByUri[uri] = nextId
            files[nextId] = uri
          }
          val title = try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
              if (it.moveToFirst()) it.getString(0) else null
            }
          } catch (_: Exception) { null }
          titles[id] = title?.takeIf { it.isNotBlank() } ?: "Audio"
          if (data.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0) {
            try {
              context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
              saved.add(id)
            } catch (_: SecurityException) {
              // This provider may offer only session access.
            }
          }
          tracks.pushMap(trackPayload(id))

        }
      }
      saveLibrary()
      promise.resolve(tracks)
    }
  }

  init {
    handler.post { restoreLibrary() }
    context.addActivityEventListener(events)
  }

  private fun trackPayload(id: String) = Arguments.createMap().apply {
    putString("id", id)
    putString("title", titles[id] ?: "Audio")
  }

  private fun restoreLibrary() {
    val allowed = context.contentResolver.persistedUriPermissions
      .filter { it.isReadPermission }.map { it.uri }.toSet()
    val rows = try { JSONArray(prefs.getString("tracks-v1", "[]") ?: "[]") }
      catch (_: org.json.JSONException) { JSONArray() }
    for (index in 0 until rows.length().coerceAtMost(2000)) {
      val row = rows.optJSONObject(index) ?: continue
      val uri = Uri.parse(row.optString("uri", ""))
      val id = row.optString("id", "")
      val title = row.optString("title", "")
      if (uri.scheme != "content" || uri !in allowed || id.isBlank() ||
          title.isBlank() || id in files || uri in idsByUri) continue
      files[id] = uri
      idsByUri[uri] = id
      titles[id] = title
      saved.add(id)
    }
    saveLibrary()
  }

  private fun saveLibrary() {
    val rows = JSONArray()
    files.filterKeys { it in saved }.forEach { (id, uri) ->
      rows.put(JSONObject().put("id", id).put("title", titles[id]).put("uri", uri.toString()))
    }
    prefs.edit().putString("tracks-v1", rows.toString()).apply()
  }

  @ReactMethod
  fun library(promise: Promise) { handler.post {
    val tracks = Arguments.createArray()
    files.keys.forEach { tracks.pushMap(trackPayload(it)) }
    promise.resolve(tracks)
  } }

  // Only previously selected SAF URIs; return opaque IDs and metadata, never a URI.
  @ReactMethod
  fun selectionCatalog(promise: Promise) { handler.post {
    val tracks = Arguments.createArray()
    for ((id, uri) in files) {
      try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
          null, null, null)?.use {
          if (it.moveToFirst() && !it.isNull(0) && !it.isNull(1) &&
              it.getString(0).endsWith(".flac", ignoreCase = true) && it.getLong(1) > 0) {
            val payload = trackPayload(id)
            payload.putDouble("bytes", it.getLong(1).toDouble())
            tracks.pushMap(payload)
          }
        }
      } catch (_: Exception) {
        // Missing grants and unknown sizes are excluded from the byte-capped deck.
      }
    }
    promise.resolve(tracks)
  } }

  @ReactMethod
  fun loadPhoneReviews(promise: Promise) { handler.post {
    promise.resolve(prefs.getString("phone-reviews-v1", "[]") ?: "[]")
  } }

  @ReactMethod
  fun savePhoneReviews(reviews: String, promise: Promise) { handler.post {
    if (reviews.length > 320000) {
      promise.reject("TOO_LARGE", "Selection is too large")
    } else {
      prefs.edit().putString("phone-reviews-v1", reviews).apply()
      promise.resolve(null)
    }
  } }

  override fun invalidate() {
    context.removeActivityEventListener(events)
    handler.post {
      previousPick?.reject("AUDIO_SHUTDOWN", "Player is closing")
      previousPick = null
      pendingPlayer?.release()
      pendingPlayer = null
      player?.release()
      player = null
    }
    super.invalidate()
  }

  @ReactMethod
  fun pick(promise: Promise) {
    handler.post {
      val activity = context.currentActivity
      if (activity == null || previousPick != null) {
        promise.reject("PICK_BUSY", "The file picker is unavailable")
        return@post
      }
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "audio/*"
        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      previousPick = promise
      try { activity.startActivityForResult(intent, PICK_AUDIO) }
      catch (_: Exception) { previousPick = null; promise.reject("PICK_FAILED", "The file picker could not open") }
    }
  }

  private fun state() = Arguments.createMap().apply {
    val audio = player
    val duration = try { audio?.duration?.coerceAtLeast(0) ?: 0 } catch (_: IllegalStateException) { 0 }
    val position = if (status == "ended") duration
      else try { audio?.currentPosition?.coerceAtLeast(0) ?: 0 } catch (_: IllegalStateException) { 0 }
    putString("trackId", currentId)
    putString("status", status)
    putInt("durationMs", duration)
    putInt("positionMs", position)
  }

  @ReactMethod
  fun load(id: String, promise: Promise) {
    handler.post {
      val uri = files[id]
      if (uri == null || pendingPlayer != null) {
        promise.reject("UNKNOWN_TRACK", "Choose a local track first")
        return@post
      }
      val next = MediaPlayer()
      pendingPlayer = next
      next.setOnErrorListener { failed, _, _ ->
        if (pendingPlayer == failed) {
          failed.release()
          pendingPlayer = null
          promise.reject("AUDIO_LOAD", "This audio file could not be opened")
        } else if (player == failed) {
          status = "error"
        }
        true
      }
      next.setOnPreparedListener { ready ->
        if (pendingPlayer != ready) return@setOnPreparedListener
        pendingPlayer = null
        player?.release()
        player = ready
        ready.setVolume(volume, volume)
        ready.setOnCompletionListener { finished -> if (player == finished) status = "ended" }
        currentId = id
        status = "ready"
        promise.resolve(state())
      }
      try {
        next.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
        next.setDataSource(context, uri)
        next.prepareAsync()
      } catch (_: Exception) {
        next.release()
        pendingPlayer = null
        promise.reject("AUDIO_LOAD", "This audio file could not be opened")
      }
    }
  }

  @ReactMethod
  fun play(promise: Promise) { handler.post {
    try { requireNotNull(player).start(); status = "playing"; promise.resolve(state()) }
    catch (_: Exception) { promise.reject("AUDIO_PLAY", "Audio could not start") }
  } }
  @ReactMethod
  fun pause(promise: Promise) { handler.post {
    try { player?.pause(); if (player != null) status = "paused"; promise.resolve(state()) }
    catch (_: Exception) { promise.reject("AUDIO_PAUSE", "Audio could not pause") }
  } }
  @ReactMethod
  fun seek(ms: Double, promise: Promise) { handler.post {
    try {
      val audio = requireNotNull(player)
      require(ms.isFinite())
      audio.seekTo(ms.coerceIn(0.0, audio.duration.coerceAtLeast(0).toDouble()).toInt())
      if (status == "ended") status = "paused"
      promise.resolve(state())
    } catch (_: Exception) { promise.reject("AUDIO_SEEK", "Audio position is unavailable") }
  } }
  @ReactMethod
  fun setVolume(next: Double, promise: Promise) { handler.post {
    try {
      require(next.isFinite())
      volume = next.coerceIn(0.0, 1.0).toFloat()
      player?.setVolume(volume, volume)
      promise.resolve(null)
    } catch (_: Exception) { promise.reject("AUDIO_VOLUME", "Invalid audio volume") }
  } }
  @ReactMethod
  fun snapshot(promise: Promise) { handler.post { promise.resolve(state()) } }

  companion object { private const val PICK_AUDIO = 3914 }
}
