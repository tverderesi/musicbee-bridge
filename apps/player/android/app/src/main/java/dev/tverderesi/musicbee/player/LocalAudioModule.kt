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

class LocalAudioModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val handler = Handler(Looper.getMainLooper())
  private val files = mutableMapOf<String, Uri>()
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
          tracks.pushMap(Arguments.createMap().apply {
            putString("id", id)
            putString("title", title?.takeIf { it.isNotBlank() } ?: "Audio")
          })
        }
      }
      promise.resolve(tracks)
    }
  }

  init { context.addActivityEventListener(events) }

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
