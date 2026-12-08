package dev.tverderesi.musicbee.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class LastFmApiTest {
  private val credentials = LastFmCredentials("stub", "test-secret")
  @Test fun scrobbleIsSignedAndMetadataStaysOutOfTheUrl() {
    val request = LastFmApi.prepare(credentials, "track.scrobble",
      mapOf("track" to "Jóga", "timestamp" to "1800000000", "artist" to "Björk", "sk" to "session"))
    assertEquals("https://ws.audioscrobbler.com/2.0/", request.url)
    val body = requireNotNull(request.postBody)
    assertTrue(body.contains("artist=Bj%C3%B6rk"))
    assertTrue(body.contains("track=J%C3%B3ga"))
    assertTrue(body.contains("api_sig=f9432319ee25297add7abb499dea8c01"))
    assertFalse(body.contains(credentials.secret))
  }

  @Test fun authIsRestrictedToTheFixedDomainAndEscapesBrowserState() {
    val request = LastFmApi.prepare(credentials, "auth.getSession", mapOf("token" to "a&api_key=b"))
    assertNull(request.postBody)
    assertTrue(request.url.startsWith("https://ws.audioscrobbler.com/2.0/?"))
    assertTrue(request.url.contains("token=a%26api_key%3Db"))
    assertEquals("https://www.last.fm/api/auth/?api_key=stub&token=a%26api_key%3Db",
      LastFmApi.authorizationUrl("stub", "a&api_key=b"))
  }

  @Test fun unsupportedOperationsAndFieldsFailBeforeNetwork() {
    assertThrows(IllegalArgumentException::class.java) {
      LastFmApi.prepare(credentials, "track.updateNowPlaying", emptyMap())
    }
    assertThrows(IllegalArgumentException::class.java) {
      LastFmApi.prepare(credentials, "track.scrobble", mapOf("filePath" to "/private"))
    }
    assertThrows(IllegalArgumentException::class.java) {
      LastFmApi.prepare(credentials, "auth.getToken", mapOf("api_key" to "override"))
    }
  }
}
