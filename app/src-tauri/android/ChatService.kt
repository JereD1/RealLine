// Keeps RealLine running while it's in the background or the screen is off, so chat keeps
// reaching the overlay. Android lets an app keep working out of sight only as a "foreground
// service", which must show a notification. The build copies this file next to MainActivity
// and declares the service in AndroidManifest.xml (see .github/workflows/android.yml).
package app.realline.desktop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

class ChatService : Service() {
  private var wake: PowerManager.WakeLock? = null
  private var wifi: WifiManager.WifiLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val count = intent?.getIntExtra(EXTRA_COUNT, 0) ?: 0
    val note = notification(count)
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(NOTE_ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTE_ID, note)
    }
    // Keep the processor and Wi-Fi awake while the screen is off.
    if (wake == null) {
      wake = (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RealLine:chat").apply { setReferenceCounted(false); acquire() }
    }
    if (wifi == null) {
      @Suppress("DEPRECATION")
      wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager)
        .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "RealLine:chat").apply { setReferenceCounted(false); acquire() }
    }
    return START_NOT_STICKY
  }

  // Swiping RealLine away from recent apps closes it, chat pages included.
  override fun onTaskRemoved(rootIntent: Intent?) {
    stopSelf()
  }

  override fun onDestroy() {
    wake?.let { if (it.isHeld) it.release() }
    wifi?.let { if (it.isHeld) it.release() }
    wake = null
    wifi = null
    super.onDestroy()
  }

  private fun notification(count: Int): Notification {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, "Reading chat", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Shown while RealLine reads your stream's chat in the background"
          setShowBadge(false)
        }
      )
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val tap = open?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val text = if (count == 1) "Reading chat from 1 source. Tap to open." else "Reading chat from $count sources. Tap to open."
    @Suppress("DEPRECATION")
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    b.setContentTitle("RealLine is reading chat")
      .setContentText(text)
      .setSmallIcon(applicationInfo.icon)
      .setOngoing(true)
      .setShowWhen(false)
    if (tap != null) b.setContentIntent(tap)
    if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    return b.build()
  }

  companion object {
    private const val CHANNEL = "realline-chat"
    private const val NOTE_ID = 7001
    private const val EXTRA_COUNT = "count"

    /** Starts the service (or updates its notification) while there are sources; stops it when none. */
    fun update(context: Context, count: Int) {
      val intent = Intent(context, ChatService::class.java).putExtra(EXTRA_COUNT, count)
      try {
        if (count <= 0) {
          context.stopService(intent)
        } else if (Build.VERSION.SDK_INT >= 26) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (e: Exception) {
        // Android refuses to start it while RealLine is in the background; the next change
        // made in the app (or the next launch) starts it.
      }
    }
  }
}
