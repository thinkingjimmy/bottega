/**
 * [INPUT]: Screen content children and a host backdropId prop from React Native.
 * [OUTPUT]: Hardware RenderNode backdrop recording on Android 13+ (API 33+) with zero CPU readback.
 * [POS]: Sibling backdrop source paired with T3LiquidGlassView inside AndroidHomeDockHost and AndroidBlurTargetView.
 * [PROTOCOL]: Update this header when making changes.
 */

package expo.modules.t3nativecontrols

import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderNode
import android.os.Build
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

class T3LiquidGlassBackdropView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {
  private val renderNode: RenderNode? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      RenderNode("T3LiquidGlassBackdrop")
    } else {
      null
    }

  private var isRecording = false

  var backdropId: String = ""
    set(value) {
      if (field == value) return
      if (isAttachedToWindow && field.isNotEmpty()) {
        T3LiquidGlassRegistry.unregisterBackdrop(field, this)
      }
      field = value
      if (isAttachedToWindow && field.isNotEmpty()) {
        T3LiquidGlassRegistry.registerBackdrop(field, this)
      }
      invalidate()
    }

  internal fun liveRenderNode(): RenderNode? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null
    val hasArea = width > 0 && height > 0
    return renderNode?.takeIf { !isRecording && hasArea && it.hasDisplayList() }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (backdropId.isNotEmpty()) {
      T3LiquidGlassRegistry.registerBackdrop(backdropId, this)
    }
  }

  override fun onDetachedFromWindow() {
    if (backdropId.isNotEmpty()) {
      T3LiquidGlassRegistry.unregisterBackdrop(backdropId, this)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      renderNode?.setUseCompositingLayer(false, null)
      renderNode?.discardDisplayList()
    }
    super.onDetachedFromWindow()
  }

  private fun canRecordBackdrop(): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      !isRecording &&
      T3LiquidGlassRegistry.hasConsumers(backdropId)

  private fun shouldRecordIntoNode(canvas: Canvas, node: RenderNode?): Boolean {
    if (node == null || !canvas.isHardwareAccelerated) return false
    val hasArea = width > 0 && height > 0
    return hasArea && canRecordBackdrop()
  }

  override fun dispatchDraw(canvas: Canvas) {
    val node = renderNode
    if (shouldRecordIntoNode(canvas, node) && node != null) {
      val hadDisplayList = node.hasDisplayList()
      node.setPosition(0, 0, width, height)
      // Share one full-backdrop compositing layer across all glass capsules so WebView functors
      // render once at full backdrop bounds instead of into tiny capsule-sized RenderEffect layers.
      node.setUseCompositingLayer(true, null)
      isRecording = true
      try {
        val recordingCanvas = node.beginRecording(width, height)
        super.dispatchDraw(recordingCanvas)
      } finally {
        node.endRecording()
        isRecording = false
      }
      canvas.drawRenderNode(node)
      if (!hadDisplayList) {
        T3LiquidGlassRegistry.invalidateConsumers(backdropId)
      }
      return
    }
    if (canvas.isHardwareAccelerated && !isRecording && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      node?.setUseCompositingLayer(false, null)
      node?.discardDisplayList()
    }
    super.dispatchDraw(canvas)
  }
}
