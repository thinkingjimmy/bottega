/**
 * [INPUT]: Backdrop id, capsule corner radius, theme polarity, blur radius, and refraction strength props.
 * [OUTPUT]: Hardware AGSL Liquid Glass capsule on API 33+ with capsule-sized blur and translucent fallback.
 * [POS]: Native Android glass container backing floating dock pills, thread controls, and composer surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

package expo.modules.t3nativecontrols

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.util.Log
import android.view.View
import android.view.ViewOutlineProvider
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.min

class T3LiquidGlassView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {
  private val density = context.resources.displayMetrics.density
  private val glassNode: RenderNode? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      RenderNode("T3LiquidGlass")
    } else {
      null
    }
  private val runtimeShader: RuntimeShader? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      runCatching { RuntimeShader(LIQUID_GLASS_AGSL) }
        .onFailure { error -> Log.w("T3LiquidGlass", "AGSL shader compile failed", error) }
        .getOrNull()
    } else {
      null
    }
  private val supportsLiveGlass: Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && runtimeShader != null

  private val selfWindowLocation = IntArray(2)
  private val backdropWindowLocation = IntArray(2)
  private val fallbackRect = RectF()
  private val fallbackFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val fallbackStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = density
  }

  private var effectDirty = true
  private var lastEffectWidth = -1
  private var lastEffectHeight = -1
  private var lastOffsetX = Float.NaN
  private var lastOffsetY = Float.NaN

  private val preDrawListener = ViewTreeObserver.OnPreDrawListener {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      syncBackdropPlacement()
    }
    true
  }

  private fun resetPlacementCache() {
    lastOffsetX = Float.NaN
    lastOffsetY = Float.NaN
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun syncBackdropPlacement() {
    if (!isHardwareAccelerated || runtimeShader == null) return
    val backdropView =
      if (isShown && width > 0 && height > 0) {
        T3LiquidGlassRegistry.findBackdrop(backdropId)?.takeIf {
          it.isAttachedToWindow && it.liveRenderNode() != null
        }
      } else {
        null
      }
    if (backdropView != null) {
      getLocationInWindow(selfWindowLocation)
      backdropView.getLocationInWindow(backdropWindowLocation)
      val offsetX = (selfWindowLocation[0] - backdropWindowLocation[0]).toFloat()
      val offsetY = (selfWindowLocation[1] - backdropWindowLocation[1]).toFloat()
      if (offsetX != lastOffsetX || offsetY != lastOffsetY) {
        invalidate()
      }
    }
  }

  var backdropId: String = ""
    set(value) {
      if (field == value) return
      if (isAttachedToWindow && supportsLiveGlass && field.isNotEmpty()) {
        T3LiquidGlassRegistry.unregisterConsumer(field, this)
      }
      field = value
      if (isAttachedToWindow && supportsLiveGlass && field.isNotEmpty()) {
        T3LiquidGlassRegistry.registerConsumer(field, this)
      }
      invalidate()
    }

  var cornerRadius: Float = 28f
    set(value) {
      if (field == value) return
      field = value
      effectDirty = true
      invalidateOutline()
      invalidate()
    }

  var dark: Boolean = false
    set(value) {
      if (field == value) return
      field = value
      effectDirty = true
      invalidate()
    }

  var blurRadius: Float = 14f
    set(value) {
      if (field == value) return
      field = value.coerceIn(0f, 48f)
      effectDirty = true
      invalidate()
    }

  var refractionStrength: Float = 0.24f
    set(value) {
      if (field == value) return
      field = value.coerceIn(0f, 0.5f)
      effectDirty = true
      invalidate()
    }

  init {
    setWillNotDraw(false)
    clipToOutline = true
    outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        val radiusPx = resolvedRadiusPx(view.width, view.height)
        outline.setRoundRect(0, 0, view.width, view.height, radiusPx)
      }
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (supportsLiveGlass) {
      viewTreeObserver.addOnPreDrawListener(preDrawListener)
      if (backdropId.isNotEmpty()) {
        T3LiquidGlassRegistry.registerConsumer(backdropId, this)
      }
    }
  }

  override fun onDetachedFromWindow() {
    if (supportsLiveGlass) {
      if (viewTreeObserver.isAlive) {
        viewTreeObserver.removeOnPreDrawListener(preDrawListener)
      }
      if (backdropId.isNotEmpty()) {
        T3LiquidGlassRegistry.unregisterConsumer(backdropId, this)
      }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      glassNode?.discardDisplayList()
    }
    resetPlacementCache()
    super.onDetachedFromWindow()
  }

  override fun onVisibilityChanged(changedView: View, visibility: Int) {
    super.onVisibilityChanged(changedView, visibility)
    if (isAttachedToWindow && supportsLiveGlass && backdropId.isNotEmpty()) {
      T3LiquidGlassRegistry.findBackdrop(backdropId)?.invalidate()
    }
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    effectDirty = true
    invalidateOutline()
  }

  private fun resolvedRadiusPx(w: Int, h: Int): Float {
    val maxRadius = min(w, h) * 0.5f
    return (cornerRadius * density).coerceIn(0f, maxRadius.coerceAtLeast(0f))
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun updateRenderEffectIfNeeded(node: RenderNode, shader: RuntimeShader) {
    if (!effectDirty && lastEffectWidth == width && lastEffectHeight == height) return
    lastEffectWidth = width
    lastEffectHeight = height
    effectDirty = false

    val radiusPx = resolvedRadiusPx(width, height).coerceAtLeast(1f)
    shader.setFloatUniform("uSize", width.toFloat(), height.toFloat())
    shader.setFloatUniform("uRadius", radiusPx)
    shader.setFloatUniform("uDensity", density)
    shader.setFloatUniform("uRefraction", refractionStrength)
    shader.setFloatUniform("uDark", if (dark) 1f else 0f)

    val shaderEffect = RenderEffect.createRuntimeShaderEffect(shader, "content")
    val blurPx = (blurRadius * density).coerceAtLeast(0.5f)
    val blurEffect = RenderEffect.createBlurEffect(blurPx, blurPx, Shader.TileMode.CLAMP)
    node.setRenderEffect(RenderEffect.createChainEffect(shaderEffect, blurEffect))
  }

  private fun drawFallbackSurface(canvas: Canvas) {
    val radiusPx = resolvedRadiusPx(width, height)
    fallbackRect.set(0f, 0f, width.toFloat(), height.toFloat())
    fallbackFillPaint.color = if (dark) {
      Color.argb(232, 34, 34, 38)
    } else {
      Color.argb(236, 252, 252, 254)
    }
    canvas.drawRoundRect(fallbackRect, radiusPx, radiusPx, fallbackFillPaint)

    val inset = fallbackStrokePaint.strokeWidth * 0.5f
    fallbackRect.inset(inset, inset)
    fallbackStrokePaint.color = if (dark) {
      Color.argb(46, 255, 255, 255)
    } else {
      Color.argb(24, 15, 23, 42)
    }
    canvas.drawRoundRect(fallbackRect, radiusPx, radiusPx, fallbackStrokePaint)
  }

  private class LiveGlassInputs(
    val node: RenderNode,
    val shader: RuntimeShader,
    val backdropView: T3LiquidGlassBackdropView,
    val backdropNode: RenderNode
  )

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun resolveLiveGlassInputs(canvas: Canvas): LiveGlassInputs? {
    val node = if (canvas.isHardwareAccelerated) glassNode else null
    val shader = if (node != null) runtimeShader else null
    if (node == null || shader == null) return null
    val backdropView =
      T3LiquidGlassRegistry.findBackdrop(backdropId)?.takeIf { it.isAttachedToWindow }
    val backdropNode = backdropView?.liveRenderNode()
    return if (backdropView != null && backdropNode != null) {
      LiveGlassInputs(node, shader, backdropView, backdropNode)
    } else {
      null
    }
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun drawLiveGlass(canvas: Canvas, inputs: LiveGlassInputs) {
    getLocationInWindow(selfWindowLocation)
    inputs.backdropView.getLocationInWindow(backdropWindowLocation)
    val offsetX = (selfWindowLocation[0] - backdropWindowLocation[0]).toFloat()
    val offsetY = (selfWindowLocation[1] - backdropWindowLocation[1]).toFloat()
    lastOffsetX = offsetX
    lastOffsetY = offsetY

    inputs.node.setPosition(0, 0, width, height)
    inputs.node.setClipToBounds(true)
    val recording = inputs.node.beginRecording(width, height)
    try {
      recording.translate(-offsetX, -offsetY)
      recording.drawRenderNode(inputs.backdropNode)
    } finally {
      inputs.node.endRecording()
    }
    updateRenderEffectIfNeeded(inputs.node, inputs.shader)
    canvas.drawRenderNode(inputs.node)
  }

  private fun tryDrawLiveGlass(canvas: Canvas): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return false
    val inputs = resolveLiveGlassInputs(canvas)
    if (inputs != null) {
      drawLiveGlass(canvas, inputs)
    }
    return inputs != null
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (width > 0 && height > 0 && !tryDrawLiveGlass(canvas)) {
      if (canvas.isHardwareAccelerated) {
        resetPlacementCache()
      }
      drawFallbackSurface(canvas)
    }
    super.dispatchDraw(canvas)
  }

  private companion object {
    // Original AGSL rounded-box lens refraction, dispersion, adaptive tint, and Fresnel rim highlight.
    private const val LIQUID_GLASS_AGSL = """
      uniform shader content;
      uniform float2 uSize;
      uniform float uRadius;
      uniform float uDensity;
      uniform float uRefraction;
      uniform float uDark;

      float3 sampleBackdrop(float2 uv, float3 surface) {
        half4 raw = content.eval(uv);
        float a = clamp(float(raw.a), 0.0, 1.0);
        return float3(raw.rgb) + surface * (1.0 - a);
      }

      float roundedBoxSdf(float2 p, float2 halfSize, float r) {
        float2 q = abs(p) - halfSize + float2(r);
        return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
      }

      float2 roundedBoxNormal(float2 p, float2 halfSize, float r) {
        float eps = 1.0;
        float dx = roundedBoxSdf(p + float2(eps, 0.0), halfSize, r)
                 - roundedBoxSdf(p - float2(eps, 0.0), halfSize, r);
        float dy = roundedBoxSdf(p + float2(0.0, eps), halfSize, r)
                 - roundedBoxSdf(p - float2(0.0, eps), halfSize, r);
        float len = max(length(float2(dx, dy)), 0.0001);
        return float2(dx, dy) / len;
      }

      half4 main(float2 fragCoord) {
        float2 halfSize = uSize * 0.5;
        float r = clamp(uRadius, 1.0, min(halfSize.x, halfSize.y));
        float2 centered = fragCoord - halfSize;
        float dist = roundedBoxSdf(centered, halfSize, r);

        float mask = smoothstep(0.75, -0.75, dist);
        if (mask <= 0.001) {
          return half4(0.0);
        }

        float inset = max(-dist, 0.0);
        float bezel = min(r * 0.85, min(halfSize.x, halfSize.y) * 0.58);
        float edgeT = clamp(1.0 - inset / max(bezel, 1.0), 0.0, 1.0);
        float lens = edgeT * edgeT * (3.0 - 2.0 * edgeT);
        float2 normal = roundedBoxNormal(centered, halfSize, r);

        float shift = lens * bezel * uRefraction;
        float dispersion = shift * 0.14;
        float2 maxCoord = max(uSize - float2(1.0), float2(1.0));
        float2 baseUv = clamp(fragCoord - normal * shift, float2(1.0), maxCoord);
        float2 uvR = clamp(baseUv - normal * dispersion, float2(1.0), maxCoord);
        float2 uvB = clamp(baseUv + normal * dispersion, float2(1.0), maxCoord);

        float3 surface = mix(float3(0.96, 0.965, 0.975), float3(0.08, 0.085, 0.10), uDark);
        float3 refracted;
        refracted.r = sampleBackdrop(uvR, surface).r;
        refracted.g = sampleBackdrop(baseUv, surface).g;
        refracted.b = sampleBackdrop(uvB, surface).b;

        float luma = dot(refracted, float3(0.2126, 0.7152, 0.0722));
        float satBoost = mix(1.18, 1.12, uDark);
        float3 vivid = mix(float3(luma), refracted, satBoost);

        float3 lightTint = float3(0.985, 0.988, 1.0);
        float3 darkTint = float3(0.11, 0.115, 0.13);
        float tintStrength = mix(0.42, 0.50, uDark);
        float3 glass = mix(vivid, mix(lightTint, darkTint, uDark), tintStrength);

        float rimWidth = max(2.2 * uDensity, 2.0);
        float rimBand = smoothstep(rimWidth, 0.0, inset);
        float topLight = clamp(dot(normal, normalize(float2(-0.35, -0.94))), 0.0, 1.0);
        float bottomBounce = clamp(dot(normal, normalize(float2(0.25, 0.97))), 0.0, 1.0);
        float specStrength = mix(0.68, 0.34, uDark) * rimBand * (0.28 + 0.72 * topLight)
                           + mix(0.24, 0.14, uDark) * rimBand * bottomBounce;
        glass = clamp(glass + float3(specStrength), 0.0, 1.0);

        float contourWidth = max(0.85 * uDensity, 1.0);
        float contour = smoothstep(contourWidth, 0.0, inset) * (1.0 - uDark) * 0.06;
        glass = clamp(glass - float3(contour), 0.0, 1.0);

        return half4(half3(glass * mask), half(mask));
      }
    """
  }
}
