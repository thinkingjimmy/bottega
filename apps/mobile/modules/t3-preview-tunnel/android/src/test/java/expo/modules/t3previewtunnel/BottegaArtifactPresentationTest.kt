// [INPUT]: Android reveal requests, visibility commits and preview loads.
// [OUTPUT]: Regression coverage for stale frames, editor handoffs and renderer recovery.
// [POS]: Tests native preview state without a running WebView.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BottegaArtifactPresentationTest {
  @Test fun aDelayedFrameCannotReopenAnEditorAfterReactClosedIt() {
    val surface = BottegaArtifactPresentation()
    surface.commit("space", false)
    val tap = BottegaArtifactPresentation.request()
    assertFalse(surface.canReveal(tap, "chat"))
    assertTrue(surface.canReveal(tap, "space"))
    surface.commit("space", true)
    surface.commit("space", false)
    assertFalse(surface.canReveal(tap, "space"))
    assertTrue(surface.canReveal(BottegaArtifactPresentation.request(), "space"))
    val replacement = BottegaArtifactPresentation()
    replacement.commit("space", false)
    assertFalse(replacement.canReveal(tap, "space"))
  }

  @Test fun retryAfterRendererLossKeepsTheRequestedPageWithOrWithoutASession() {
    val url = "https://example.org/editor"
    for (key in listOf("space", null)) {
      val host = BottegaTunnelWebViewHost()
      host.setSessionKey(key)
      assertFalse(host.shouldSkipPropLoad(url))
      var restored: Pair<String, String?>? = null
      host.reload(null, "local") { restored = it to host.lastPropUrl }
      assertEquals("local" to url, restored)
    }
  }
}
