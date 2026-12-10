/**
 * [INPUT]: Dynamic iOS home dock tab descriptors, bundled custom tab icons, and long-press gesture hits on UITabBar.
 * [OUTPUT]: Built UITabBarItems (including Slot 4's compact ↕ indicator), simultaneous long-press recognition on iOS 26+ Liquid Glass UITabBar, and window-space anchor payloads.
 * [POS]: Isolates Bottega's customizable home dock UITabBar helpers outside inherited T3SidebarTabBarView.swift.
 * [PROTOCOL]: Update this header when making changes.
 */

import UIKit
import UIKit.UIGestureRecognizerSubclass

private final class DockLongPressGestureRecognizer: UILongPressGestureRecognizer {
  weak var tabBar: UITabBar?
  var onTouchesBegan: ((CGPoint) -> Void)?

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    if let tabBar, let touch = touches.first {
      onTouchesBegan?(touch.location(in: tabBar))
    }
    super.touchesBegan(touches, with: event)
  }

  override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool {
    if let tabBar, let otherView = preventingGestureRecognizer.view, otherView.isDescendant(of: tabBar) {
      return false
    }
    return super.canBePrevented(by: preventingGestureRecognizer)
  }
}

internal final class T3HomeDockTabBarHelper: NSObject, UIGestureRecognizerDelegate {
  struct BuiltDescriptors {
    let items: [UITabBarItem]
    let itemsByTab: [String: UITabBarItem]
    let order: [String]
  }

  private struct ResolvedTouchMatch {
    let index: Int
    let buttonRect: CGRect
    let rowRect: CGRect
  }

  private weak var observedTabBar: UITabBar?
  private var isLongPressActive = false
  private var suppressedTabId: String?
  private var suppressSelectionUntil: CFTimeInterval = 0
  private var pendingTouchMatch: ResolvedTouchMatch?
  private var hasPendingTouchDown = false
  private var cachedButtonRects: [CGRect] = []
  private var cachedRowRect: CGRect = .null
  private var longPressEnabledByTab: [String: Bool] = [:]
  private var orderedTabIds: [String] = []
  private var transientSelectionTabs: Set<String> = []

  func shouldSuppressSelection(for tabId: String) -> Bool {
    if isLongPressActive { return true }
    guard suppressedTabId == tabId else { return false }
    return CACurrentMediaTime() < suppressSelectionUntil
  }

  func handleSelection(_ tabId: String, restoreSelection: @escaping () -> Void) -> Bool {
    if shouldSuppressSelection(for: tabId) {
      restoreSelection()
      return false
    }
    if transientSelectionTabs.contains(tabId) {
      DispatchQueue.main.async(execute: restoreSelection)
    }
    return true
  }

  func clearPendingSelectionSuppression() {
    guard !isLongPressActive else { return }
    suppressedTabId = nil
    suppressSelectionUntil = 0
  }

  func recordTouchDown(at point: CGPoint, in tabBar: UITabBar) {
    clearPendingSelectionSuppression()
    guard !isLongPressActive else { return }
    hasPendingTouchDown = true
    pendingTouchMatch = orderedTabIds.isEmpty
      ? nil
      : resolveTouchMatch(
        at: point,
        buttons: [],
        rowRect: .null,
        in: tabBar,
        itemCount: orderedTabIds.count
      )
  }

  func resetLayoutCache() {
    cachedButtonRects = []
    cachedRowRect = .null
    pendingTouchMatch = nil
  }

  func cacheRestingGeometry(
    buttons: [UIView],
    rowRect: CGRect,
    in tabBar: UITabBar,
    itemCount: Int
  ) {
    guard itemCount > 0 else { return }
    let ordered = Self.orderedTabButtons(from: buttons, in: tabBar)
    if ordered.count == itemCount {
      cachedButtonRects = ordered.map { tabBar.convert($0.bounds, from: $0) }
      if !rowRect.isNull, !rowRect.isEmpty {
        cachedRowRect = rowRect
      }
    } else if cachedRowRect.isNull, !rowRect.isNull, !rowRect.isEmpty {
      cachedRowRect = rowRect
    }
  }

  static func orderedTabButtons(from buttons: [UIView], in tabBar: UITabBar) -> [UIView] {
    let isRTL = tabBar.effectiveUserInterfaceLayoutDirection == .rightToLeft
    return buttons.sorted { lhs, rhs in
      let leftX = tabBar.convert(lhs.bounds, from: lhs).minX
      let rightX = tabBar.convert(rhs.bounds, from: rhs).minX
      return isRTL ? leftX > rightX : leftX < rightX
    }
  }

  func installLongPress(
    on tabBar: UITabBar,
    target: Any,
    action: Selector
  ) {
    observedTabBar = tabBar
    let longPress = DockLongPressGestureRecognizer(target: target, action: action)
    longPress.tabBar = tabBar
    longPress.onTouchesBegan = { [weak self, weak tabBar] point in
      guard let tabBar else { return }
      self?.recordTouchDown(at: point, in: tabBar)
    }
    longPress.minimumPressDuration = 0.30
    longPress.allowableMovement = 14
    longPress.cancelsTouchesInView = true
    longPress.delegate = self
    tabBar.addGestureRecognizer(longPress)
  }

  func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    guard let tabBar = observedTabBar, !orderedTabIds.isEmpty else { return true }
    // Reuse the touch-down slot so thumb drift within allowableMovement cannot cross into a neighbor.
    let match: ResolvedTouchMatch?
    if hasPendingTouchDown {
      match = pendingTouchMatch
      hasPendingTouchDown = false
    } else {
      match = resolveTouchMatch(
        at: gestureRecognizer.location(in: tabBar),
        buttons: [],
        rowRect: .null,
        in: tabBar,
        itemCount: orderedTabIds.count
      )
    }
    guard let match, orderedTabIds.indices.contains(match.index) else {
      pendingTouchMatch = nil
      return false
    }
    guard longPressEnabledByTab[orderedTabIds[match.index]] ?? true else {
      pendingTouchMatch = nil
      return false
    }
    pendingTouchMatch = match
    return true
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    guard let tabBar = observedTabBar, let otherView = otherGestureRecognizer.view else {
      return false
    }
    return otherView.isDescendant(of: tabBar)
  }

  func buildDescriptors(
    _ descriptors: [[String: Any]],
    pullRequestIcon: UIImage?,
    issueIcon: UIImage?,
    standardIcon: (UIImage?) -> UIImage?
  ) -> BuiltDescriptors {
    var order: [String] = []
    var items: [UITabBarItem] = []
    var itemsByTab: [String: UITabBarItem] = [:]
    var nextLongPressEnabled: [String: Bool] = [:]
    var nextTransientTabs: Set<String> = []

    for (index, descriptor) in descriptors.enumerated() {
      guard let id = descriptor["id"] as? String else { continue }
      let label = (descriptor["label"] as? String) ?? id
      let symbol = (descriptor["symbol"] as? String) ?? "circle"
      let selectedSymbol = descriptor["selectedSymbol"] as? String
      let customIcon = descriptor["customIcon"] as? String
      let showChevron = (descriptor["showSwitcherChevron"] as? Bool) ?? false
      let longPressEnabled = (descriptor["longPressEnabled"] as? Bool) ?? true
      let transientSelection = (descriptor["transientSelection"] as? Bool) ?? false

      let baseImage = Self.resolveIcon(
        symbol: symbol,
        customIcon: customIcon,
        pullRequestIcon: pullRequestIcon,
        issueIcon: issueIcon
      )
      let selectedImage = selectedSymbol.flatMap {
        Self.resolveIcon(
          symbol: $0,
          customIcon: customIcon,
          pullRequestIcon: pullRequestIcon,
          issueIcon: issueIcon
        )
      }

      func renderImage(_ image: UIImage?) -> UIImage? {
        guard let image else { return nil }
        return showChevron ? Self.composeSwitcherIcon(image) : standardIcon(image)
      }

      let item = UITabBarItem(
        title: nil,
        image: renderImage(baseImage),
        selectedImage: renderImage(selectedImage)
      )
      item.accessibilityLabel = label
      item.accessibilityIdentifier = "workspace-tab-\(id)"
      item.tag = index
      itemsByTab[id] = item
      order.append(id)
      items.append(item)
      nextLongPressEnabled[id] = longPressEnabled
      if transientSelection {
        nextTransientTabs.insert(id)
      }
    }

    longPressEnabledByTab = nextLongPressEnabled
    orderedTabIds = order
    transientSelectionTabs = nextTransientTabs
    resetLayoutCache()
    return BuiltDescriptors(items: items, itemsByTab: itemsByTab, order: order)
  }

  func handleLongPress(
    gesture: UILongPressGestureRecognizer,
    tabBar: UITabBar,
    buttons: [UIView],
    rowRect: CGRect,
    hostView: UIView,
    itemOrder: [String]
  ) -> [String: Any]? {
    switch gesture.state {
    case .ended, .cancelled, .failed:
      pendingTouchMatch = nil
      hasPendingTouchDown = false
      if isLongPressActive {
        isLongPressActive = false
        suppressSelectionUntil = CACurrentMediaTime() + 0.35
      }
      return nil
    case .began:
      break
    default:
      return nil
    }

    let match: ResolvedTouchMatch?
    if let pending = pendingTouchMatch, itemOrder.indices.contains(pending.index) {
      match = pending
      pendingTouchMatch = nil
    } else {
      let point = gesture.location(in: tabBar)
      match = resolveTouchMatch(
        at: point,
        buttons: buttons,
        rowRect: rowRect,
        in: tabBar,
        itemCount: itemOrder.count
      )
    }

    guard let match, itemOrder.indices.contains(match.index) else {
      return nil
    }

    let tabId = itemOrder[match.index]
    guard longPressEnabledByTab[tabId] ?? true else {
      return nil
    }

    isLongPressActive = true
    suppressedTabId = tabId
    Self.cancelConflictingGestures(in: tabBar, excluding: gesture)

    let buttonInHost = hostView.convert(match.buttonRect, from: tabBar)
    let rowInHost = hostView.convert(match.rowRect, from: tabBar)
    let buttonInWindow = hostView.window?.convert(buttonInHost, from: hostView) ?? buttonInHost
    let rowInWindow = hostView.window?.convert(rowInHost, from: hostView) ?? rowInHost
    UIImpactFeedbackGenerator(style: .medium).impactOccurred()

    return [
      "tab": tabId,
      "index": match.index,
      "x": buttonInWindow.origin.x,
      "y": buttonInWindow.origin.y,
      "width": buttonInWindow.size.width,
      "height": buttonInWindow.size.height,
      "barX": rowInWindow.origin.x,
      "barY": rowInWindow.origin.y,
      "barWidth": rowInWindow.size.width,
      "barHeight": rowInWindow.size.height,
    ]
  }

  private func resolveTouchMatch(
    at point: CGPoint,
    buttons: [UIView],
    rowRect: CGRect,
    in tabBar: UITabBar,
    itemCount: Int
  ) -> ResolvedTouchMatch? {
    guard let geometry = resolveSlotGeometry(
      buttons: buttons,
      rowRect: rowRect,
      in: tabBar,
      itemCount: itemCount
    ),
    let matchedIndex = Self.matchSlotIndex(
      at: point,
      in: geometry.buttonRects,
      rowRect: geometry.rowRect
    ),
    geometry.buttonRects.indices.contains(matchedIndex)
    else {
      return nil
    }
    return ResolvedTouchMatch(
      index: matchedIndex,
      buttonRect: geometry.buttonRects[matchedIndex],
      rowRect: geometry.rowRect
    )
  }

  private func resolveSlotGeometry(
    buttons: [UIView],
    rowRect: CGRect,
    in tabBar: UITabBar,
    itemCount: Int
  ) -> (buttonRects: [CGRect], rowRect: CGRect)? {
    guard itemCount > 0 else { return nil }
    let ordered = Self.orderedTabButtons(from: buttons, in: tabBar)
    if ordered.count == itemCount, !rowRect.isNull, !rowRect.isEmpty {
      let rects = ordered.map { tabBar.convert($0.bounds, from: $0) }
      return (rects, rowRect)
    }

    let effectiveRowRect: CGRect
    if !cachedRowRect.isNull, !cachedRowRect.isEmpty {
      effectiveRowRect = cachedRowRect
    } else if !rowRect.isNull, !rowRect.isEmpty {
      effectiveRowRect = rowRect
    } else {
      effectiveRowRect = tabBar.bounds
    }
    guard effectiveRowRect.width > 0, effectiveRowRect.height > 0 else { return nil }

    if cachedButtonRects.count == itemCount {
      return (cachedButtonRects, effectiveRowRect)
    }

    let slotWidth = effectiveRowRect.width / CGFloat(itemCount)
    let isRTL = tabBar.effectiveUserInterfaceLayoutDirection == .rightToLeft
    let rects = (0..<itemCount).map { index -> CGRect in
      let visualIndex = isRTL ? (itemCount - 1 - index) : index
      return CGRect(
        x: effectiveRowRect.minX + CGFloat(visualIndex) * slotWidth,
        y: effectiveRowRect.minY,
        width: slotWidth,
        height: effectiveRowRect.height
      )
    }
    return (rects, effectiveRowRect)
  }

  private static func matchSlotIndex(
    at point: CGPoint,
    in buttonRects: [CGRect],
    rowRect: CGRect
  ) -> Int? {
    // Check actual button bounds first so padding never lets an adjacent slot claim touches inside its neighbor.
    if let exact = buttonRects.firstIndex(where: { $0.contains(point) }) {
      return exact
    }
    if let vertical = buttonRects.firstIndex(where: { $0.insetBy(dx: 0, dy: -12).contains(point) }) {
      return vertical
    }
    guard rowRect.insetBy(dx: -8, dy: -20).contains(point) else {
      return nil
    }
    return buttonRects.enumerated().min(by: { lhs, rhs in
      abs(lhs.element.midX - point.x) < abs(rhs.element.midX - point.x)
    })?.offset
  }

  private static func cancelConflictingGestures(
    in view: UIView,
    excluding gesture: UIGestureRecognizer
  ) {
    for recognizer in view.gestureRecognizers ?? [] where recognizer !== gesture && recognizer.isEnabled {
      switch recognizer.state {
      case .possible, .began, .changed:
        recognizer.isEnabled = false
        recognizer.isEnabled = true
      default:
        break
      }
    }
    for subview in view.subviews {
      cancelConflictingGestures(in: subview, excluding: gesture)
    }
  }

  private static func resolveIcon(
    symbol: String,
    customIcon: String?,
    pullRequestIcon: UIImage?,
    issueIcon: UIImage?
  ) -> UIImage? {
    if customIcon == "pullRequest" { return pullRequestIcon }
    if customIcon == "issue" { return issueIcon }
    return UIImage(systemName: symbol) ?? UIImage(systemName: "app")
  }

  private static func composeSwitcherIcon(_ image: UIImage) -> UIImage {
    guard let chevron = UIImage(
      systemName: "chevron.up.chevron.down",
      withConfiguration: UIImage.SymbolConfiguration(pointSize: 9, weight: .semibold)
    ) else {
      return image.withRenderingMode(.alwaysTemplate)
    }
    let canvas = CGSize(width: 34, height: 28)
    let iconTarget: CGFloat = 21
    let scale = min(iconTarget / image.size.width, iconTarget / image.size.height)
    let mainSize = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    let chevronTarget: CGFloat = 10
    let chevronScale = min(chevronTarget / chevron.size.width, chevronTarget / chevron.size.height)
    let chevronSize = CGSize(
      width: chevron.size.width * chevronScale,
      height: chevron.size.height * chevronScale
    )
    let gap: CGFloat = 2
    let totalWidth = mainSize.width + gap + chevronSize.width
    let startX = (canvas.width - totalWidth) / 2
    return UIGraphicsImageRenderer(size: canvas).image { _ in
      image.draw(
        in: CGRect(
          x: startX,
          y: (canvas.height - mainSize.height) / 2,
          width: mainSize.width,
          height: mainSize.height
        )
      )
      chevron.draw(
        in: CGRect(
          x: startX + mainSize.width + gap,
          y: (canvas.height - chevronSize.height) / 2,
          width: chevronSize.width,
          height: chevronSize.height
        ),
        blendMode: .normal,
        alpha: 0.48
      )
    }.withRenderingMode(.alwaysTemplate)
  }
}
