package dev.tverderesi.musicbee.player

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.Base64
import java.io.ByteArrayOutputStream

/** Artwork is never stored or returned at original size. Call only for the currently loaded track. */
internal object TrackArtwork {
  private const val MAX_EMBEDDED_BYTES = 4 * 1024 * 1024
  private const val MAX_OUTPUT_BYTES = 256 * 1024
  private const val MAX_EMBEDDED_SIDE = 8192
  private const val MAX_OUTPUT_SIDE = 512

  fun read(context: Context, uri: Uri): String? {
    val retriever = MediaMetadataRetriever()
    val bytes = try {
      retriever.setDataSource(context, uri)
      retriever.embeddedPicture ?: return null
    } finally {
      retriever.release()
    }
    if (bytes.isEmpty() || bytes.size > MAX_EMBEDDED_BYTES) return null
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth !in 1..MAX_EMBEDDED_SIDE || bounds.outHeight !in 1..MAX_EMBEDDED_SIDE) return null

    // Power-of-two decode remains bounded before any pixel allocation.
    var sample = 1
    val widest = maxOf(bounds.outWidth, bounds.outHeight)
    while ((widest + sample - 1) / sample > MAX_OUTPUT_SIDE) sample *= 2
    val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.RGB_565
    }) ?: return null
    return try {
      if (bitmap.width > MAX_OUTPUT_SIDE || bitmap.height > MAX_OUTPUT_SIDE) return null
      val output = ByteArrayOutputStream()
      if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 82, output) || output.size() !in 1..MAX_OUTPUT_BYTES) null
      else "data:image/jpeg;base64," + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP)
    } finally {
      bitmap.recycle()
    }
  }
}
