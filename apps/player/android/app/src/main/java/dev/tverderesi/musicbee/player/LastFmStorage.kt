package dev.tverderesi.musicbee.player

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class LastFmStorage(context: Context) {
  private val directory = File(context.noBackupFilesDir, "lastfm").apply { mkdirs() }
  private val sessionFile = AtomicFile(File(directory, "session"))
  private val optOut = AtomicFile(File(directory, "opt-out"))
  private val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private fun encryptKey(): SecretKey =
    keyStore.getKey(ALIAS, null) as? SecretKey ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
      generateKey()
    }

  fun readAccount(): JSONObject? {
    if (optOut.baseFile.exists()) return null
    if (!sessionFile.baseFile.isFile && !File(sessionFile.baseFile.path + ".bak").exists()) return null
    val bytes = sessionFile.readFully()
    val key = keyStore.getKey(ALIAS, null) as? SecretKey ?: return null
    require(bytes.size in 29..4096)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
    return JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
  }

  fun writeAccount(account: JSONObject) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, encryptKey())
    require(cipher.iv.size == 12)
    write(sessionFile, cipher.iv + cipher.doFinal(account.toString().toByteArray(Charsets.UTF_8)))
    optOut.delete()
    check(!optOut.baseFile.exists())
  }

  fun disconnect() {
    // Keep opted-out state across restarts if Android cannot immediately purge data.
    write(optOut, byteArrayOf(1))
    keyStore.deleteEntry(ALIAS)
    sessionFile.delete()
    for (file in directory.listFiles().orEmpty()) {
      if (file != optOut.baseFile) require(file.delete() || !file.exists())
    }
  }

  private fun queueFile(key: String): AtomicFile {
    val scope = KEY.matchEntire(key)?.groupValues?.get(1) ?: error("Invalid queue key")
    return AtomicFile(File(directory, "$scope.json"))
  }

  fun readQueue(key: String): String? {
    val file = queueFile(key)
    return if (!file.baseFile.exists() && !File(file.baseFile.path + ".bak").exists()) null
      else String(file.readFully(), Charsets.UTF_8)
  }

  fun writeQueue(key: String, value: String) {
    val bytes = value.toByteArray(Charsets.UTF_8)
    require(bytes.size <= 8_388_608)
    write(queueFile(key), bytes)
  }

  fun removeQueue(key: String) = queueFile(key).delete()

  private fun write(file: AtomicFile, bytes: ByteArray) {
    val stream = file.startWrite()
    try {
      stream.write(bytes)
      stream.fd.sync()
      file.finishWrite(stream)
    } catch (e: Exception) {
      file.failWrite(stream)
      throw e
    }
  }

  companion object {
    private const val ALIAS = "musicbee.player.lastfm.credentials.v1"
    private val KEY = Regex("musicbee-bridge\\.lastfm\\.queue\\.v1:([a-f0-9-]{36})")
  }
}
