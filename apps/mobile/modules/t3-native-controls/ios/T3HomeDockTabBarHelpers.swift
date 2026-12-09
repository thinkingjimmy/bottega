/**
 * [INPUT]: Dynamic iOS home dock tab descriptors, bundled custom tab icons, and long-press gesture hits on UITabBar.
 * [OUTPUT]: Built UITabBarItems (including Slot 4's compact ↕ indicator) and window-space long-press anchor payloads.
 * [POS]: Isolates Bottega's customizable home dock UITabBar helpers outside inherited T3SidebarTabBarView.swift.
 * [PROTOCOL]: Update this header when making changes.
 */

import UIKit

internal final class T3HomeDockTabBarHelper {
  struct BuiltDescriptors {
    let items: [UITabBarItem]
    let itemsByTab: [String: UITabBarItem]
    let order: [String]
  }

  private var suppressSelectionUntil: CFTimeInterval = 0

  func shouldSuppressSelection() -> Bool {
    CACurrentMediaTime() < suppressSelectionUntil
  }

  func markLongPressTriggered() {
    suppressSelectionUntil = CACurrentMediaTime() + 0.35
  }

  static func orderedTabButtons(from buttons: [UIView], in tabBar: UITabBar) -> [UIView] {
    let isRTL = tabBar.effectiveUserInterfaceLayoutDirection == .rightToLeft
    return buttons.sorted { lhs, rhs in
      let leftX = tabBar.convert(lhs.bounds, from: lhs).minX
      let rightX = tabBar.convert(rhs.bounds, from: rhs).minX
      return isRTL ? leftX > rightX : leftX < rightX
    }
  }

  static func installLongPress(
    on tabBar: UITabBar,
    target: Any,
    action: Selector
  ) {
    let longPress = UILongPressGestureRecognizer(target: target, action: action)
    longPress.minimumPressDuration = 0.30
    longPress.cancelsTouchesInView = true
    tabBar.addGestureRecognizer(longPress)
  }

  static func buildDescriptors(
    _ descriptors: [[String: Any]],
    pullRequestIcon: UIImage?,
    issueIcon: UIImage?,
    standardIcon: (UIImage?) -> UIImage?
  ) -> BuiltDescriptors {
    var order: [String] = []
    var items: [UITabBarItem] = []
    var itemsByTab: [String: UITabBarItem] = [:]

    for (index, descriptor) in descriptors.enumerated() {
      guard let id = descriptor["id"] as? String else { continue }
      let label = (descriptor["label"] as? String) ?? id
      let symbol = (descriptor["symbol"] as? String) ?? "circle"
      let selectedSymbol = descriptor["selectedSymbol"] as? String
      let customIcon = descriptor["customIcon"] as? String
      let showChevron = (descriptor["showSwitcherChevron"] as? Bool) ?? false

      let baseImage = resolveIcon(
        symbol: symbol,
        customIcon: customIcon,
        pullRequestIcon: pullRequestIcon,
        issueIcon: issueIcon
      )
      let selectedImage = selectedSymbol.flatMap {
        resolveIcon(
          symbol: $0,
          customIcon: customIcon,
          pullRequestIcon: pullRequestIcon,
          issueIcon: issueIcon
        )
      }

      let renderImage: (UIImage?) -> UIImage? = { image in
        guard let image else { return nil }
        return showChevron ? composeSwitcherIcon(image) : standardIcon(image)
      }

      let item = UITabBarItem(
        title: nil,
        image: renderImage(baseImage),
        selectedImage: selectedImage.flatMap(renderImage)
      )
      item.accessibilityLabel = label
      item.accessibilityIdentifier = "workspace-tab-\(id)"
      item.tag = index
      itemsByTab[id] = item
      order.append(id)
      items.append(item)
    }

    return BuiltDescriptors(items: items, itemsByTab: itemsByTab, order: order)
  }

  static func longPressPayload(
    gesture: UILongPressGestureRecognizer,
    tabBar: UITabBar,
    buttons: [UIView],
    rowRect: CGRect,
    hostView: UIView,
    itemOrder: [String]
  ) -> [String: Any]? {
    let ordered = Self.orderedTabButtons(from: buttons, in: tabBar)
    guard gesture.state == .began, !ordered.isEmpty, ordered.count == itemOrder.count else {
      return nil
    }
    let point = gesture.location(in: tabBar)
    guard let matchedIndex = ordered.firstIndex(where: { button in
      tabBar.convert(button.bounds, from: button).insetBy(dx: -4, dy: -8).contains(point)
    }) else {
      return nil
    }

    let button = ordered[matchedIndex]
    let buttonInHost = hostView.convert(button.bounds, from: button)
    let rowInHost = hostView.convert(rowRect, from: tabBar)
    let buttonInWindow = hostView.window?.convert(buttonInHost, from: hostView) ?? buttonInHost
    let rowInWindow = hostView.window?.convert(rowInHost, from: hostView) ?? rowInHost
    UIImpactFeedbackGenerator(style: .medium).impactOccurred()

    return [
      "tab": itemOrder[matchedIndex],
      "index": matchedIndex,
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
