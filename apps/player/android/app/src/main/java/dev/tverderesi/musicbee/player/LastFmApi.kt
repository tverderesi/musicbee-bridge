package dev.tverderesi.musicbee.player

import org.json.JSONObject
import java.net.URI
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import javax.net.ssl.HttpsURLConnection
import kotlin.math.min

internal data class LastFmCredentials(val apiKey: String, val secret: String)
internal data class LastFmResponse(val status: Int, val json: JSONObject?, val retrySeconds: Long?)
internal class LastFmApi {
  private val connections = ConcurrentHashMap<String, HttpsURLConnection>()
  private val cancelled = ConcurrentHashMap.newKeySet<String>()

  fun cancel(id: String) {
    // A cancellation is consumed whether it races connection creation or a response.
    if (cancelled.size > 64) cancelled.clear()
    cancelled.add(id)
    connections.remove(id)?.disconnect()
  }

  fun cancelAll() = connections.keys.toList().forEach(::cancel)

  fun request(id: String, credentials: LastFmCredentials, method: String, fields: Map<String, String> = emptyMap()): LastFmResponse {
    val request = prepare(credentials, method, fields)
    val connection = URI(request.url).toURL().openConnection() as HttpsURLConnection
    val deadlineNs = System.nanoTime() + 10_000_000_000L
    try {
      connections[id] = connection
      check(!cancelled.contains(id))
      connection.connectTimeout = 5_000
      connection.readTimeout = 5_000
      connection.instanceFollowRedirects = false
      connection.useCaches = false
      connection.setRequestProperty("User-Agent", "MusicBeeBridgePlayer-Android/1.0 (https://github.com/tverderesi/musicbee-bridge)")
      connection.requestMethod = if (request.postBody == null) "GET" else "POST"
      if (request.postBody != null) {
        val bytes = request.postBody.toByteArray(Charsets.UTF_8)
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
        connection.setFixedLengthStreamingMode(bytes.size)
        connection.outputStream.use { it.write(bytes) }
      }
      val status = connection.responseCode
      check(status !in 300..399 && !cancelled.contains(id))
      val body = (if (status in 200..299) connection.inputStream else connection.errorStream)?.use { stream ->
        val bytes = ByteArray(65_537)
        var count = 0
        while (count < bytes.size) {
          check(System.nanoTime() < deadlineNs && !cancelled.contains(id))
          val read = stream.read(bytes, count, min(4096, bytes.size - count))
          if (read < 0) break
          count += read
        }
        check(count <= 65_536 && !cancelled.contains(id))
        runCatching { JSONObject(String(bytes, 0, count, Charsets.UTF_8)) }.getOrNull()
      }
      return LastFmResponse(status, body, connection.getHeaderField("Retry-After")?.toLongOrNull()?.coerceIn(0, 21_600))
    } finally {
      connections.remove(id)
      cancelled.remove(id)
      connection.disconnect()
    }
  }

  companion object {
    private const val ENDPOINT = "https://ws.audioscrobbler.com/2.0/"
    private val METHODS = setOf("auth.getToken", "auth.getSession", "track.scrobble")
    private fun encode(fields: Map<String, String>) =
      fields.entries.joinToString("&") { URLEncoder.encode(it.key, "UTF-8") + "=" + URLEncoder.encode(it.value, "UTF-8") }

    internal data class Prepared(val url: String, val postBody: String?)

    internal fun prepare(credentials: LastFmCredentials, method: String, fields: Map<String, String>): Prepared {
      require(method in METHODS)
      require(fields.keys.all { it in FIELDS.getValue(method) })
      val parameters = sortedMapOf("api_key" to credentials.apiKey, "method" to method).apply { putAll(fields) }
      val signature = MessageDigest.getInstance("MD5")
        .digest((parameters.entries.joinToString("") { it.key + it.value } + credentials.secret).toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it.toInt() and 255) }
      val payload = encode(parameters + mapOf("api_sig" to signature, "format" to "json"))
      return if (method.startsWith("auth.")) Prepared(ENDPOINT + "?" + payload, null) else Prepared(ENDPOINT, payload)
    }

    private val FIELDS = mapOf("auth.getToken" to emptySet(), "auth.getSession" to setOf("token"),
      "track.scrobble" to setOf("artist", "track", "sk", "duration", "timestamp", "album"))

    fun authorizationUrl(apiKey: String, token: String): String =
      "https://www.last.fm/api/auth/?" + encode(mapOf("api_key" to apiKey, "token" to token))
  }
}
