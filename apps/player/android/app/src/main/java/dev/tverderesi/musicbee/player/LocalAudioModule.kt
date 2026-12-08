package dev.tverderesi.musicbee.player

import android.app.Activity
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.provider.OpenableColumns
import android.provider.DocumentsContract
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.UUID
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

class LocalAudioModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val handler = Handler(Looper.getMainLooper())
  private val deviceMusic = DeviceMusicSource(context, handler)
  private val files = linkedMapOf<String, Uri>()
  private val titles = mutableMapOf<String, String>()
  private val folders = mutableMapOf<String, String>()
  private val trees = mutableMapOf<String, Uri>()
  private val folderWorker = Executors.newSingleThreadExecutor()
  private val saved = linkedSetOf<String>()
  private val prefs = context.getSharedPreferences("musicbee-local-library", 0)
  private val idsByUri = mutableMapOf<String, String>()
  private var previousPick: Promise? = null
  private var pendingPlayer: MediaPlayer? = null
  private var pendingLoad: Promise? = null
  private var player: MediaPlayer? = null
  private var pendingSeek = false
  private var seekPromise: Promise? = null
  private var currentId: String? = null
  private var status = "empty"
  private var volume = 1f
  private var playbackRate = 1f
  private val systemPlayback by lazy {
    AndroidPlaybackSession(context, handler,
      play = { startPlayback(null) },
      pause = { pausePlayback(null) },
      seek = { seekPlayback(it.toDouble(), null) },
    )
  }

  override fun getName() = "MusicBeeLocalAudio"

  private val events = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != PICK_AUDIO && requestCode != PICK_FOLDER) return
      val promise = previousPick ?: return
      if (requestCode == PICK_FOLDER) {
        val tree = data?.data
        if (resultCode == Activity.RESULT_OK && tree != null) {
          importFolder(tree, data.flags, promise)
        } else {
          previousPick = null
          promise.resolve(null)
        }
        return
      }
      previousPick = null
      val tracks = Arguments.createArray()
      if (resultCode == Activity.RESULT_OK && data != null) {
        val clips = data.clipData
        val uris = if (clips == null) listOfNotNull(data.data) else
          (0 until clips.itemCount.coerceAtMost(localLibraryLimit)).mapNotNull { clips.getItemAt(it).uri }
        for (uri in uris.distinctBy(::documentKey)) {
          if (uri.scheme != "content") continue
          val title = try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
              if (it.moveToFirst()) it.getString(0) else null
            }
          } catch (_: Exception) { null }
          val id = rememberTrack(uri, title?.takeIf { it.isNotBlank() } ?: "Audio") ?: continue
          if (trees[id] == null && data.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0) {
            if (persistReadPermission(uri)) {
              files[id] = uri
              saved.add(id)
            }
          }
          tracks.pushMap(trackPayload(id))
        }
      }
      saveLibrary()
      promise.resolve(tracks)
    }
  }

  private fun persistReadPermission(uri: Uri): Boolean = try {
    context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    true
  } catch (_: SecurityException) {
    // A provider may offer only access for this session.
    false
  }

  private fun documentKey(uri: Uri): String =
    if (DocumentsContract.isDocumentUri(context, uri)) {
      "${uri.authority}:${DocumentsContract.getDocumentId(uri)}"
    } else uri.toString()

  private fun rememberTrack(uri: Uri, title: String, folder: String? = null, tree: Uri? = null): String? {
    val key = documentKey(uri)
    val existing = idsByUri[key]
    if (existing == null && files.size >= localLibraryLimit) return null
    val id = existing ?: UUID.randomUUID().toString().also {
      idsByUri[key] = it
      files[it] = uri
      titles[it] = title
    }
    if (folder != null && folders[id] == null) folders[id] = folder
    if (tree != null && id !in saved) {
      trees[id] = tree
      files[id] = uri
    }
    return id
  }

  private fun importFolder(tree: Uri, flags: Int, promise: Promise) {
    folderWorker.execute {
      val result = runCatching { SafAudioFolder(context.contentResolver).tracks(tree) }
      handler.post {
        if (previousPick !== promise) return@post
        previousPick = null
        val found = result.getOrElse {
          val code = if (it is FolderScanLimit) "FOLDER_LIMIT" else "FOLDER_ACCESS"
          promise.reject(code, "The selected folder could not be imported")
          return@post
        }
        val candidates = found.map { it to DocumentsContract.buildDocumentUriUsingTree(tree, it.entry.id) }
        if (candidates.count { (_, uri) -> documentKey(uri) !in idsByUri } > localLibraryLimit - files.size) {
          promise.reject("FOLDER_LIMIT", "This folder exceeds the local library limit")
          return@post
        }
        val persisted = candidates.any { (_, uri) -> idsByUri[documentKey(uri)]?.let(saved::contains) != true } &&
          flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0 && persistReadPermission(tree)
        val payload = Arguments.createArray()
        for ((track, uri) in candidates) {
          val id = rememberTrack(uri, track.entry.name, track.folder, tree) ?: continue
          if (persisted) saved.add(id)
          payload.pushMap(trackPayload(id))
        }
        saveLibrary()
        promise.resolve(payload)
      }
    }
  }

  init {
    handler.post { restoreLibrary() }
    context.addActivityEventListener(events)
  }

  private fun trackPayload(id: String) = Arguments.createMap().apply {
    putString("id", id)
    putString("title", titles[id] ?: "Audio")
    folders[id]?.let { putString("folder", it) }
  }

  private fun restoreLibrary() {
    val allowed = context.contentResolver.persistedUriPermissions
      .filter { it.isReadPermission }.map { it.uri }.toSet()
    val rows = try { JSONArray(prefs.getString("tracks-v1", "[]") ?: "[]") }
      catch (_: org.json.JSONException) { JSONArray() }
    for (index in 0 until rows.length().coerceAtMost(localLibraryLimit)) {
      val row = rows.optJSONObject(index) ?: continue
      val uri = Uri.parse(row.optString("uri", ""))
      val id = row.optString("id", "")
      val title = row.optString("title", "")
      if (uri.scheme != "content" || id.isBlank() || title.isBlank() || id in files) continue
      val tree = row.optString("tree", "").takeIf { it.isNotBlank() }?.let(Uri::parse)
      val granted = if (tree == null) uri in allowed else try {
        tree in allowed && uri == DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getDocumentId(uri))
      } catch (_: IllegalArgumentException) { false }
      if (!granted) continue
      val key = documentKey(uri)
      if (key in idsByUri) continue
      files[id] = uri
      idsByUri[key] = id
      titles[id] = title
      if (tree != null) trees[id] = tree
      row.optString("folder", "").takeIf { it.isNotBlank() }?.let { folders[id] = it }
      saved.add(id)
    }
    saveLibrary()
  }

  private fun saveLibrary() {
    val rows = JSONArray()
    files.filterKeys { it in saved }.forEach { (id, uri) ->
      rows.put(JSONObject().put("id", id).put("title", titles[id]).put("uri", uri.toString()).apply {
        folders[id]?.let { put("folder", it) }
        trees[id]?.let { put("tree", it.toString()) }
      })
    }
    prefs.edit().putString("tracks-v1", rows.toString()).apply()
  }

  private fun libraryPayload() = Arguments.createArray().apply {
    files.keys.forEach { pushMap(trackPayload(it)) }
    deviceMusic.appendTo(this)
  }

  @ReactMethod
  fun library(promise: Promise) { handler.post {
    deviceMusic.read(promise, explicit = false, snapshot = ::libraryPayload)
  } }

  // Call after the user opts in and grants Android's music and audio permission.
  @ReactMethod
  fun importDeviceLibrary(promise: Promise) { handler.post {
    deviceMusic.read(promise, explicit = true, snapshot = ::libraryPayload)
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
    deviceMusic.appendTo(tracks, flacOnly = true)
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

  @ReactMethod
  fun loadLibraryPreferences(promise: Promise) { handler.post {
    promise.resolve(prefs.getString("library-preferences-v1", DEFAULT_PREFERENCES) ?: DEFAULT_PREFERENCES)
  } }

  @ReactMethod
  fun saveLibraryPreferences(json: String, promise: Promise) { handler.post {
    if (json.length > 320000) {
      promise.reject("TOO_LARGE", "Library preferences are too large")
    } else {
      prefs.edit().putString("library-preferences-v1", json).apply()
      promise.resolve(null)
    }
  } }

  override fun invalidate() {
    context.removeActivityEventListener(events)
    folderWorker.shutdownNow()
    handler.post {
      previousPick?.reject("AUDIO_SHUTDOWN", "Player is closing")
      previousPick = null
      systemPlayback.close()
      deviceMusic.close()
      cancelSeek()
      pendingLoad?.reject("AUDIO_SHUTDOWN", "Player is closing")
      pendingLoad = null
      pendingPlayer?.release()
      pendingPlayer = null
      player?.release()
      player = null
    }
    super.invalidate()
  }

  @ReactMethod
  fun pick(promise: Promise) = openPicker(false, promise)

  @ReactMethod
  fun pickFolder(promise: Promise) = openPicker(true, promise)

  private fun openPicker(folder: Boolean, promise: Promise) {
    handler.post {
      val activity = context.currentActivity
      if (activity == null || previousPick != null) {
        promise.reject("PICK_BUSY", "The file picker is unavailable")
        return@post
      }
      val intent = if (folder) Intent(Intent.ACTION_OPEN_DOCUMENT_TREE) else
        Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE)
          type = "audio/*"
          putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
      previousPick = promise
      try { activity.startActivityForResult(intent, if (folder) PICK_FOLDER else PICK_AUDIO) }
      catch (_: Exception) { previousPick = null; promise.reject("PICK_FAILED", "The file picker could not open") }
    }
  }

  private fun playbackDisplay(): PlaybackDisplay {
    val audio = player
    val duration = try { audio?.duration?.coerceAtLeast(0) ?: 0 } catch (_: IllegalStateException) { 0 }
    val position = if (status == "ended") duration
      else try { audio?.currentPosition?.coerceAtLeast(0) ?: 0 } catch (_: IllegalStateException) { 0 }
    val id = currentId
    val track = id?.let(deviceMusic::track)
    return PlaybackDisplay(id, track?.title ?: titles[id], track?.artist, track?.album, status, position, duration, playbackRate)
  }

  private fun publish() { systemPlayback.publish(playbackDisplay()) }

  private fun state() = playbackDisplay().let { state ->
    Arguments.createMap().apply {
      putString("trackId", state.id)
      putString("status", state.status)
      putInt("durationMs", state.duration)
      putInt("positionMs", state.position)
    }
  }

  private fun cancelSeek() {
    seekPromise?.reject("AUDIO_SEEK", "Audio position changed before the seek completed")
    seekPromise = null
    pendingSeek = false
  }

  @ReactMethod
  fun load(id: String, promise: Promise) {
    handler.post {
      val uri = files[id] ?: deviceMusic.find(id)
      if (uri == null || pendingPlayer != null) {
        promise.reject("UNKNOWN_TRACK", "Choose a local track first")
        return@post
      }
      val next = MediaPlayer()
      pendingPlayer = next
      pendingLoad = promise
      next.setOnErrorListener { failed, _, _ ->
        if (pendingPlayer == failed) {
          failed.release()
          pendingPlayer = null
          pendingLoad = null
          promise.reject("AUDIO_LOAD", "This audio file could not be opened")
        } else if (player == failed) {
          cancelSeek()
          status = "error"
          publish()
        }
        true
      }
      next.setOnPreparedListener { ready ->
        if (pendingPlayer != ready) return@setOnPreparedListener
        pendingPlayer = null
        pendingLoad = null
        cancelSeek()
        systemPlayback.cancelStart()
        player?.release()
        player = ready
        ready.setVolume(volume, volume)
        ready.setOnCompletionListener { finished ->
          if (player == finished) {
            status = "ended"
            publish()
          }
        }
        ready.setOnSeekCompleteListener { seeking ->
          if (player != seeking || !pendingSeek) return@setOnSeekCompleteListener
          if (status == "ended") status = "paused"
          val promiseToResolve = seekPromise
          pendingSeek = false
          seekPromise = null
          publish()
          promiseToResolve?.resolve(state())
        }
        currentId = id
        status = "ready"
        publish()
        promise.resolve(state())
      }
      try {
        next.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
        next.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK)
        next.setDataSource(context, uri)
        next.prepareAsync()
      } catch (_: Exception) {
        next.release()
        pendingPlayer = null
        pendingLoad = null
        promise.reject("AUDIO_LOAD", "This audio file could not be opened")
      }
    }
  }

  @ReactMethod
  fun play(promise: Promise) { handler.post { startPlayback(promise) } }

  private fun startPlayback(promise: Promise?) {
    val audio = player
    val id = currentId
    if (audio == null || id == null || status == "error" || pendingPlayer != null || pendingSeek) {
      promise?.reject("AUDIO_PLAY", "Audio could not start")
      return
    }
    if (status == "playing") { promise?.resolve(state()); return }
    systemPlayback.begin { focused ->
      if (!focused || player != audio || currentId != id || pendingPlayer != null) {
        promise?.reject("AUDIO_PLAY", "Audio could not take focus")
        publish()
      } else {
        try {
          // setPlaybackParams starts a prepared/paused player with a nonzero speed.
          // Only do this after audio focus is granted and playback is requested.
          audio.playbackParams = PlaybackParams().allowDefaults().setSpeed(playbackRate)
          status = "playing"
          publish()
          promise?.resolve(state())
        } catch (_: Exception) {
          status = "error"
          publish()
          promise?.reject("AUDIO_PLAY", "Audio could not start")
        }
      }
    }
  }

  @ReactMethod
  fun pause(promise: Promise) { handler.post { pausePlayback(promise) } }

  private fun pausePlayback(promise: Promise?) {
    systemPlayback.cancelStart()
    try {
      if (status == "playing") { player?.pause(); status = "paused" }
      publish()
      promise?.resolve(state())
    } catch (_: Exception) {
      status = "error"
      publish()
      promise?.reject("AUDIO_PAUSE", "Audio could not pause")
    }
  }

  @ReactMethod
  fun seek(ms: Double, promise: Promise) { handler.post { seekPlayback(ms, promise) } }

  private fun seekPlayback(ms: Double, promise: Promise?) {
    try {
      val audio = requireNotNull(player)
      require(ms.isFinite() && !pendingSeek && pendingPlayer == null)
      val position = ms.coerceIn(0.0, audio.duration.coerceAtLeast(0).toDouble()).toInt()
      pendingSeek = true
      seekPromise = promise
      try { audio.seekTo(position) }
      catch (error: Exception) { pendingSeek = false; seekPromise = null; throw error }
    } catch (_: Exception) { promise?.reject("AUDIO_SEEK", "Audio position is unavailable") }
  }

  @ReactMethod
  fun setVolume(next: Double, promise: Promise) { handler.post {
    try {
      require(next.isFinite())
      volume = next.coerceIn(0.0, 1.0).toFloat()
      player?.setVolume(volume, volume)
      promise.resolve(null)
    } catch (_: Exception) { promise.reject("AUDIO_VOLUME", "Invalid audio volume") }
  } }
  private fun currentTrackUri(id: String): Uri? =
    if (currentId == id) files[id] ?: deviceMusic.find(id) else null

  @ReactMethod
  fun readCurrentTrackTags(id: String, promise: Promise) { handler.post {
    val uri = currentTrackUri(id)
    if (uri == null) promise.resolve(null)
    else deviceMusic.readEmbeddedTags(uri, promise, requireScrobbleTags = true) { currentTrackUri(id) == uri }
  } }

  @ReactMethod
  fun readTrackMetadata(id: String, promise: Promise) { handler.post {
    val uri = currentTrackUri(id)
    if (uri == null) promise.resolve(null)
    else deviceMusic.readEmbeddedTags(uri, promise, requireScrobbleTags = false) { currentTrackUri(id) == uri }
  } }

  private fun canReadLyricsTree(tree: Uri): Boolean =
    context.checkUriPermission(tree, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION) ==
      android.content.pm.PackageManager.PERMISSION_GRANTED

  @ReactMethod
  fun readTrackLyrics(id: String, promise: Promise) { handler.post {
    val uri = currentTrackUri(id)
    val folder = folders[id]
    val tree = trees[id]
    if (uri == null || folder == null || tree == null || !canReadLyricsTree(tree)) promise.resolve(null)
    else deviceMusic.readLyrics(tree, uri, folder, promise) {
      currentTrackUri(id) == uri && trees[id] == tree && folders[id] == folder && canReadLyricsTree(tree)
    }
  } }

  @ReactMethod
  fun readTrackArtwork(id: String, promise: Promise) { handler.post {
    val uri = currentTrackUri(id)
    if (uri == null) promise.resolve(null)
    else deviceMusic.readArtwork(uri, promise) { currentTrackUri(id) == uri }
  } }

  @ReactMethod
  fun snapshot(promise: Promise) { handler.post { promise.resolve(state()) } }

  @ReactMethod
  fun setPlaybackRate(rate: Double, promise: Promise) { handler.post {
    try {
      require(rate.isFinite() && rate in 0.5..2.0)
      val next = rate.toFloat()
      if (status == "playing") {
        val audio = requireNotNull(player)
        if (audio.isPlaying) audio.playbackParams = PlaybackParams().allowDefaults().setSpeed(next)
      }
      playbackRate = next
      publish()
      promise.resolve(null)
    } catch (_: Exception) { promise.reject("AUDIO_RATE", "Playback speed is unavailable for this audio") }
  } }

  companion object {
    private const val DEFAULT_PREFERENCES = """{"favorites":[],"playlists":[]}"""
    private const val PICK_AUDIO = 3914
    private const val PICK_FOLDER = 3915
  }
}
