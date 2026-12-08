package dev.tverderesi.musicbee.player

import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.text.InputType
import android.view.ViewGroup
import android.widget.EditText
import android.widget.LinearLayout
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors

class LastFmModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val worker = Executors.newSingleThreadExecutor()
  private val vault by lazy { LastFmStorage(context) }
  private val api = LastFmApi()
  private data class Pending(val credentials: LastFmCredentials, val token: String)
  private var pending: Pending? = null

  override fun getName() = "MusicBeeLastFm"
  override fun getConstants(): Map<String, Any> = mapOf("version" to 1)

  private fun run(promise: Promise, block: () -> Any?) {
    worker.execute {
      try { promise.resolve(block()) }
      catch (_: Exception) { promise.reject("LAST_FM", "Last.fm action failed") }
    }
  }

  @ReactMethod
  fun restore(promise: Promise) = run(promise) { vault.readAccount()?.let(::accountView) }

  @ReactMethod
  fun startAuthorization(promise: Promise) {
    val activity = context.currentActivity ?: run { promise.reject("LAST_FM", "No active window"); return }
    activity.runOnUiThread {
      if (activity.isFinishing || activity.isDestroyed) {
        promise.reject("LAST_FM", "No active window")
        return@runOnUiThread
      }
      val key = EditText(activity).apply {
        setHint(R.string.last_fm_api_key)
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        if (android.os.Build.VERSION.SDK_INT >= 26) importantForAutofill = android.view.View.IMPORTANT_FOR_AUTOFILL_NO
      }
      val secret = EditText(activity).apply {
        setHint(R.string.last_fm_api_secret)
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        if (android.os.Build.VERSION.SDK_INT >= 26) importantForAutofill = android.view.View.IMPORTANT_FOR_AUTOFILL_NO
      }
      val layout = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        val padding = (24 * resources.displayMetrics.density).toInt()
        setPadding(padding, 0, padding, 0)
        addView(key, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        addView(secret, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
      }
      val cancel = { key.text.clear(); secret.text.clear(); promise.resolve("cancelled") }
      val dialog = AlertDialog.Builder(activity).setTitle(R.string.last_fm_setup).setMessage(R.string.last_fm_setup_detail)
        .setView(layout).setNegativeButton(android.R.string.cancel) { _, _ -> cancel() }
        .setPositiveButton(R.string.last_fm_open_browser, null).create()
      dialog.window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
      dialog.setOnCancelListener { cancel() }
      dialog.setOnShowListener {
        dialog.window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
          val apiKey = key.text.toString().trim()
          val apiSecret = secret.text.toString().trim()
          if (!HEX_KEY.matches(apiKey)) { key.error = context.getString(R.string.last_fm_invalid_key); return@setOnClickListener }
          if (!HEX_KEY.matches(apiSecret)) { secret.error = context.getString(R.string.last_fm_invalid_key); return@setOnClickListener }
          key.text.clear()
          secret.text.clear()
          dialog.dismiss()
          worker.execute {
            try {
              check(vault.readAccount() == null)
              pending = null
              val credentials = LastFmCredentials(apiKey, apiSecret)
              val result = api.request("token", credentials, "auth.getToken")
              val token = result.json?.optString("token")?.takeIf { it.isNotBlank() && it.length <= 256 }
              check(result.status in 200..299 && token != null)
              pending = Pending(credentials, token)
              activity.runOnUiThread {
                try {
                  check(!activity.isFinishing && !activity.isDestroyed)
                  activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(LastFmApi.authorizationUrl(apiKey, token))))
                  promise.resolve("browser-open")
                } catch (_: Exception) {
                  worker.execute { pending = null }
                  promise.reject("LAST_FM", "Could not open browser")
                }
              }
            } catch (_: Exception) { promise.reject("LAST_FM", "Last.fm authorization failed") }
          }
        }
      }
      dialog.show()
    }
  }

  @ReactMethod
  fun finishAuthorization(promise: Promise) = run(promise) {
    val awaiting = pending ?: error("No pending authorization")
    val response = api.request("session", awaiting.credentials, "auth.getSession", mapOf("token" to awaiting.token))
    if (response.json?.optInt("error") == 14) return@run null
    val session = response.json?.optJSONObject("session") ?: error("No Last.fm session")
    val sessionKey = session.optString("key")
    val name = session.optString("name")
    check(response.status in 200..299 && name.isNotBlank() && name.length <= 256 && HEX_KEY.matches(sessionKey))
    val account = JSONObject().put("scope", UUID.randomUUID().toString()).put("name", name)
      .put("key", sessionKey).put("apiKey", awaiting.credentials.apiKey).put("secret", awaiting.credentials.secret)
    vault.writeAccount(account)
    pending = null
    accountView(account)
  }

  @ReactMethod
  fun disconnect(promise: Promise) {
    api.cancelAll()
    run(promise) {
      pending = null
      vault.disconnect()
      null
    }
  }

  @ReactMethod
  fun readQueue(key: String, promise: Promise) = run(promise) { vault.readQueue(key) }
  @ReactMethod
  fun writeQueue(key: String, value: String, promise: Promise) = run(promise) { vault.writeQueue(key, value); null }
  @ReactMethod
  fun removeQueue(key: String, promise: Promise) = run(promise) { vault.removeQueue(key); null }
  @ReactMethod
  fun abort(id: String) { api.cancel(id) }

  @ReactMethod
  fun submit(id: String, scope: String, track: ReadableMap, startedAtMs: Double, promise: Promise) = run(promise) {
    val account = vault.readAccount()
    if (account == null || account.getString("scope") != scope) return@run outcome("blocked") { putString("reason", "session") }
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val connection = manager.getNetworkCapabilities(manager.activeNetwork)
    if (connection?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) != true) return@run outcome("retry")
    val artist = track.getString("artist").orEmpty().trim()
    val title = track.getString("title").orEmpty().trim()
    val duration = track.getDouble("durationMs")
    require(artist.length in 1..512 && title.length in 1..512 && duration.isFinite() && duration > 30_000)
    require(startedAtMs in 1.0..System.currentTimeMillis().toDouble())
    val payload = mutableMapOf("artist" to artist, "track" to title, "sk" to account.getString("key"),
      "duration" to (duration / 1000).toLong().toString(), "timestamp" to (startedAtMs / 1000).toLong().toString())
    if (track.hasKey("album") && !track.isNull("album")) track.getString("album")?.trim()?.take(512)?.takeIf { it.isNotEmpty() }?.let { payload["album"] = it }
    val credentials = LastFmCredentials(account.getString("apiKey"), account.getString("secret"))
    submitResult(api.request(id, credentials, "track.scrobble", payload))
  }

  private fun submitResult(response: LastFmResponse): WritableMap {
    val error = response.json?.optInt("error", -1) ?: -1
    if (error in setOf(11, 16, 29) || response.status == 429) return outcome("retry") {
      response.retrySeconds?.let { putDouble("retryAfterMs", (it * 1000).toDouble()) }
    }
    if (error in setOf(4, 9)) return outcome("blocked") { putString("reason", "session") }
    if (error in setOf(2, 3, 5, 10, 13, 26)) return outcome("blocked") { putString("reason", "configuration") }
    if (error in setOf(6, 7)) return outcome("ignored") { putInt("code", error) }
    if (error != -1 || response.status !in 200..299) return outcome("uncertain")
    val scrobbles = response.json?.optJSONObject("scrobbles")
    val result = scrobbles?.optJSONObject("scrobble") ?: scrobbles?.optJSONArray("scrobble")?.optJSONObject(0)
    val code = result?.optJSONObject("ignoredMessage")?.optInt("code", -1) ?: -1
    return when {
      code == 0 -> outcome("accepted")
      code == 5 -> outcome("retry") { putDouble("retryAfterMs", 21_600_000.0) }
      code > 0 -> outcome("ignored") { putInt("code", code) }
      else -> outcome("uncertain")
    }
  }

  private fun accountView(account: JSONObject) = Arguments.createMap().apply {
    putString("scope", account.getString("scope"))
    putString("name", account.getString("name"))
  }

  private fun outcome(kind: String, fields: WritableMap.() -> Unit = {}) =
    Arguments.createMap().apply { putString("kind", kind); fields() }

  override fun invalidate() {
    api.cancelAll()
    worker.shutdown()
    super.invalidate()
  }

  companion object { private val HEX_KEY = Regex("[a-fA-F0-9]{32}") }
}
