/**
 * [INPUT]: Backdrop and glass view registrations keyed by host backdropId.
 * [OUTPUT]: Weakly tracked backdrop lookup and consumer invalidation for Android Liquid Glass.
 * [POS]: Coordinates sibling backdrop capture and glass refraction inside t3-native-controls without leaking views.
 * [PROTOCOL]: Update this header when making changes.
 */

package expo.modules.t3nativecontrols

import android.os.Build
import expo.modules.kotlin.modules.ModuleDefinitionBuilder
import java.lang.ref.WeakReference
import java.util.WeakHashMap

internal fun ModuleDefinitionBuilder.registerLiquidGlassViews() {
  Constant("supportsLiquidGlass") {
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
  }

  View(T3LiquidGlassBackdropView::class) {
    Name("LiquidGlassBackdrop")
    Prop("backdropId") { view: T3LiquidGlassBackdropView, value: String ->
      view.backdropId = value
    }
  }

  View(T3LiquidGlassView::class) {
    Name("LiquidGlass")
    Prop("backdropId") { view: T3LiquidGlassView, value: String ->
      view.backdropId = value
    }
    Prop("cornerRadius") { view: T3LiquidGlassView, value: Float ->
      view.cornerRadius = value
    }
    Prop("dark") { view: T3LiquidGlassView, value: Boolean ->
      view.dark = value
    }
    Prop("blurRadius") { view: T3LiquidGlassView, value: Float ->
      view.blurRadius = value
    }
    Prop("refractionStrength") { view: T3LiquidGlassView, value: Float ->
      view.refractionStrength = value
    }
  }
}

internal object T3LiquidGlassRegistry {
  private val backdrops = HashMap<String, WeakReference<T3LiquidGlassBackdropView>>()
  private val consumersById = HashMap<String, WeakHashMap<T3LiquidGlassView, Unit>>()

  fun registerBackdrop(id: String, view: T3LiquidGlassBackdropView) {
    if (id.isEmpty()) return
    backdrops[id] = WeakReference(view)
    invalidateConsumers(id)
  }

  fun unregisterBackdrop(id: String, view: T3LiquidGlassBackdropView) {
    if (id.isEmpty()) return
    val current = backdrops[id]?.get()
    if (current == null || current === view) {
      backdrops.remove(id)
    }
  }

  fun findBackdrop(id: String): T3LiquidGlassBackdropView? {
    val view = if (id.isEmpty()) null else backdrops[id]?.get()
    if (view == null && id.isNotEmpty()) {
      backdrops.remove(id)
    }
    return view
  }

  fun registerConsumer(id: String, view: T3LiquidGlassView) {
    if (id.isEmpty()) return
    val bucket = consumersById.getOrPut(id) { WeakHashMap() }
    bucket[view] = Unit
    findBackdrop(id)?.invalidate()
  }

  fun unregisterConsumer(id: String, view: T3LiquidGlassView) {
    if (id.isEmpty()) return
    val bucket = consumersById[id] ?: return
    if (bucket.remove(view) != null) {
      if (bucket.isEmpty()) {
        consumersById.remove(id)
      }
      if (!hasConsumers(id)) {
        findBackdrop(id)?.invalidate()
      }
    }
  }

  fun hasConsumers(id: String): Boolean {
    val bucket = if (id.isEmpty()) null else consumersById[id]
    val active = bucket?.keys?.any { it.isAttachedToWindow && it.isShown } == true
    if (bucket != null && bucket.isEmpty()) {
      consumersById.remove(id)
    }
    return active
  }

  fun invalidateConsumers(id: String) {
    if (id.isEmpty()) return
    val bucket = consumersById[id] ?: return
    for (consumer in bucket.keys) {
      if (consumer.isAttachedToWindow && consumer.isShown) {
        consumer.postInvalidateOnAnimation()
      }
    }
  }
}
