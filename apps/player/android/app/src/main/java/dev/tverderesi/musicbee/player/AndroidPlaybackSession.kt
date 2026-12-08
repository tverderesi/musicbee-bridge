package dev.tverderesi.musicbee.player

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.Looper

internal data class PlaybackDisplay(
  val id: String? = null,
  val title: String? = null,
  val artist: String? = null,
  val album: String? = null,
  val status: String = "empty",
  val position: Int = 0,
  val duration: Int = 0,
  val rate: Float = 1f,
)

/** Main-thread transport controls and media foreground lifetime. MediaPlayer owns actual state. */
internal class AndroidPlaybackSession(
  private val context: Context,
  private val handler: Handler,
  private val play: () -> Unit,
  private val pause: () -> Unit,
  private val seek: (Long) -> Unit,
) {
  private val media = MediaSession(context, "LocalMusic")
  private val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private var display = PlaybackDisplay()
  private var service: LocalPlaybackService? = null
  private var foreground = false
  private var focused = false
  private var noisyRegistered = false
  private var closed = false
  private var pending: ((Boolean) -> Unit)? = null

  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    // No automatic resume on gain: it could override a pause made during the interruption.
    if (change < 0) {
      if (Looper.myLooper() == handler.looper) { if (focused) pause() }
      else handler.post { if (focused) pause() }
    }
  }
  private val focusRequest = if (Build.VERSION.SDK_INT >= 26) AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
    .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
    .setWillPauseWhenDucked(true)
    .setOnAudioFocusChangeListener(focusListener, handler)
    .build() else null

  private val noisy = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) pause()
    }
  }

  private val demote = Runnable {
    if (display.status != "playing" && pending == null && foreground) {
      service?.demote()
      foreground = false
    }
  }
  private val finishIdleService = Runnable {
    if (display.status != "playing" && pending == null) {
      service?.finish()
      service = null
      foreground = false
      manager.cancel(LocalPlaybackService.NOTIFICATION_ID)
    }
  }
  private val startTimeout = Runnable { finishRequest() }

  init {
    media.setCallback(object : MediaSession.Callback() {
      override fun onPlay() { if (display.id != null) play() }
      override fun onPause() { pause() }
      override fun onStop() { pause() }
      override fun onSeekTo(pos: Long) { if (display.duration > 0) seek(pos) }
    }, handler)
    media.setSessionActivity(openPlayer())
  }

  fun begin(start: (Boolean) -> Unit) {
    if (closed || pending != null) { start(false); return }
    handler.removeCallbacks(demote)
    handler.removeCallbacks(finishIdleService)
    if (foreground) { start(requestFocus()); return }
    owner = this
    pending = start
    val intent = Intent(context, LocalPlaybackService::class.java)
    try {
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      handler.postDelayed(startTimeout, START_TIMEOUT_MS)
    } catch (_: RuntimeException) {
      // Preserve in-app playback when foreground launch is denied but the user still has audio focus.
      finishRequest()
    }
  }

  fun cancelStart() {
    handler.removeCallbacks(startTimeout)
    val callback = pending
    pending = null
    callback?.invoke(false)
  }

  private fun finishRequest() {
    handler.removeCallbacks(startTimeout)
    val callback = pending ?: return
    pending = null
    callback(requestFocus())
    if (display.status != "playing") scheduleIdle()
  }

  fun promote(next: LocalPlaybackService) {
    if (closed || display.id == null) { next.finish(); return }
    service = next
    try {
      next.show(notification())
      foreground = true
    } catch (_: RuntimeException) {
      foreground = false
      service = null
      next.finish()
    }
    // Audio focus for a background request is allowed only after promotion on Android 15+.
    finishRequest()
    if (display.status != "playing") scheduleIdle()
  }

  fun detach(old: LocalPlaybackService) {
    if (service !== old) return
    service = null
    foreground = false
    if (display.status == "playing") pause()
  }

  fun toggle() { if (display.status == "playing") pause() else if (display.id != null) play() }

  fun publish(next: PlaybackDisplay) {
    if (closed) return
    val previous = display
    display = next
    media.isActive = next.id != null
    if (previous.id != next.id || previous.duration != next.duration || previous.title != next.title ||
      previous.artist != next.artist || previous.album != next.album) {
      media.setMetadata(if (next.id == null) null else MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_MEDIA_ID, next.id)
        .putString(MediaMetadata.METADATA_KEY_TITLE, next.title)
        .putString(MediaMetadata.METADATA_KEY_ARTIST, next.artist)
        .putString(MediaMetadata.METADATA_KEY_ALBUM, next.album)
        .putLong(MediaMetadata.METADATA_KEY_DURATION, next.duration.toLong())
        .build())
    }
    val playing = next.status == "playing"
    val state = when (next.status) {
      "playing" -> PlaybackState.STATE_PLAYING
      "ready", "paused", "ended" -> PlaybackState.STATE_PAUSED
      "error" -> PlaybackState.STATE_ERROR
      else -> PlaybackState.STATE_NONE
    }
    val actions = if (next.id == null || next.status == "error") 0L else
      PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
        (if (next.duration > 0) PlaybackState.ACTION_SEEK_TO else 0)
    media.setPlaybackState(PlaybackState.Builder().setActions(actions)
      .setState(state, next.position.toLong(), if (playing) next.rate else 0f).build())
    if (service != null) manager.notify(LocalPlaybackService.NOTIFICATION_ID, notification())
    if (playing) {
      handler.removeCallbacks(demote)
      handler.removeCallbacks(finishIdleService)
      enableNoisy()
    } else {
      abandonFocus()
      disableNoisy()
      scheduleIdle()
    }
  }

  private fun scheduleIdle() {
    handler.removeCallbacks(demote)
    handler.removeCallbacks(finishIdleService)
    // Brief grace period allows a normal same-queue handoff after a track ends.
    handler.postDelayed(demote, IDLE_GRACE_MS)
    handler.postDelayed(finishIdleService, NOTIFICATION_IDLE_MS)
  }

  @Suppress("DEPRECATION")
  private fun requestFocus(): Boolean {
    if (focused) return true
    val result = try {
      if (Build.VERSION.SDK_INT >= 26 && focusRequest != null) audio.requestAudioFocus(focusRequest)
      else audio.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
    } catch (_: RuntimeException) { AudioManager.AUDIOFOCUS_REQUEST_FAILED }
    focused = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    return focused
  }

  @Suppress("DEPRECATION")
  private fun abandonFocus() {
    if (!focused) return
    focused = false
    if (Build.VERSION.SDK_INT >= 26 && focusRequest != null) audio.abandonAudioFocusRequest(focusRequest)
    else audio.abandonAudioFocus(focusListener)
  }

  @Suppress("DEPRECATION")
  private fun enableNoisy() {
    if (noisyRegistered) return
    val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
    if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(noisy, filter, Context.RECEIVER_NOT_EXPORTED)
    else context.registerReceiver(noisy, filter)
    noisyRegistered = true
  }

  private fun disableNoisy() {
    if (!noisyRegistered) return
    context.unregisterReceiver(noisy)
    noisyRegistered = false
  }

  private fun openPlayer() = PendingIntent.getActivity(context, 0,
    Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  @Suppress("DEPRECATION")
  private fun notification(): Notification {
    val channelLabel = context.getString(R.string.playback_channel)
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, channelLabel, NotificationManager.IMPORTANCE_LOW))
      Notification.Builder(context, CHANNEL)
    } else Notification.Builder(context)
    val playing = display.status == "playing"
    val toggle = PendingIntent.getService(context, 1,
      Intent(context, LocalPlaybackService::class.java).setAction(LocalPlaybackService.ACTION_TOGGLE),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val icon = if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
    val label = context.getString(if (playing) R.string.playback_pause else R.string.playback_play)
    return builder
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setStyle(Notification.MediaStyle().setMediaSession(media.sessionToken).setShowActionsInCompactView(0))
      .setContentTitle(display.title ?: context.getString(R.string.app_name))
      .setContentText(display.artist)
      .setContentIntent(openPlayer()).setOnlyAlertOnce(true).setOngoing(playing)
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .addAction(Notification.Action.Builder(icon, label, toggle).build())
      .build()
  }

  fun close() {
    if (closed) return
    closed = true
    cancelStart()
    handler.removeCallbacks(demote)
    handler.removeCallbacks(finishIdleService)
    disableNoisy()
    abandonFocus()
    service?.finish()
    service = null
    foreground = false
    if (owner === this) {
      owner = null
      manager.cancel(LocalPlaybackService.NOTIFICATION_ID)
    }
    media.release()
  }

  companion object {
    var owner: AndroidPlaybackSession? = null
      private set
    private const val CHANNEL = "local-music-playback"
    private const val START_TIMEOUT_MS = 4_000L
    private const val IDLE_GRACE_MS = 3_000L
    private const val NOTIFICATION_IDLE_MS = 5 * 60 * 1_000L
  }
}
