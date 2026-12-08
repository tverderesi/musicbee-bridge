package dev.tverderesi.musicbee.player

import android.app.Service
import android.app.Notification
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/** Private foreground lifetime for the same player that serves React Native, not another queue. */
class LocalPlaybackService : Service() {
  private var attachedOwner: AndroidPlaybackSession? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val owner = AndroidPlaybackSession.owner
    if (owner == null) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    attachedOwner = owner
    if (intent?.action == ACTION_TOGGLE) owner.toggle()
    else owner.promote(this)
    return START_NOT_STICKY
  }

  internal fun show(notification: Notification) {
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  internal fun demote() { stopForeground(STOP_FOREGROUND_DETACH) }

  internal fun finish() {
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    attachedOwner?.detach(this)
    attachedOwner = null
    super.onDestroy()
  }

  companion object {
    internal const val NOTIFICATION_ID = 1207
    internal const val ACTION_TOGGLE = "dev.tverderesi.musicbee.player.TOGGLE_LOCAL_PLAYBACK"
  }
}
