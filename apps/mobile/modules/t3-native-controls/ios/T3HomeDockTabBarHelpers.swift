/**
 * [INPUT]: Fixed iOS home dock tab descriptors and bundled PR/Issue custom icons.
 * [OUTPUT]: Built UITabBarItems including the vector-drawn Track (PR arc + Issue ring-dot) icon.
 * [POS]: Isolates Bottega's home dock UITabBar item builder outside inherited T3SidebarTabBarView.swift.
 * [PROTOCOL]: Update this header when making changes.
 */

import UIKit

internal final class T3HomeDockTabBarHelper {
  struct BuiltDescriptors {
    let items: [UITabBarItem]
    let itemsByTab: [String: UITabBarItem]
    let order: [String]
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

    for (index, descriptor) in descriptors.enumerated() {
      guard let id = descriptor["id"] as? String else { continue }
      let label = (descriptor["label"] as? String) ?? id
      let symbol = (descriptor["symbol"] as? String) ?? "circle"
      let selectedSymbol = descriptor["selectedSymbol"] as? String
      let customIcon = descriptor["customIcon"] as? String

      let baseImage = Self.resolveIcon(
        symbol: symbol,
        customIcon: customIcon,
        filled: false,
        pullRequestIcon: pullRequestIcon,
        issueIcon: issueIcon
      )
      let selectedImage: UIImage?
      if selectedSymbol != nil || customIcon == "track" {
        selectedImage = Self.resolveIcon(
          symbol: selectedSymbol ?? symbol,
          customIcon: customIcon,
          filled: true,
          pullRequestIcon: pullRequestIcon,
          issueIcon: issueIcon
        )
      } else {
        selectedImage = nil
      }

      let item = UITabBarItem(
        title: nil,
        image: standardIcon(baseImage),
        selectedImage: standardIcon(selectedImage)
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

  static func renderTrackIcon(filled: Bool) -> UIImage {
    let size = CGSize(width: 24, height: 24)
    let strokeWidth: CGFloat = filled ? 2.1 : 1.85
    return UIGraphicsImageRenderer(size: size).image { _ in
      UIColor.black.setStroke()
      UIColor.black.setFill()

      // Top-right Issue ring + center dot.
      let issueRing = UIBezierPath(
        arcCenter: CGPoint(x: 17, y: 7.5),
        radius: 3.5,
        startAngle: 0,
        endAngle: .pi * 2,
        clockwise: true
      )
      issueRing.lineWidth = strokeWidth
      issueRing.stroke()

      let dotRadius: CGFloat = filled ? 1.35 : 1.15
      UIBezierPath(
        arcCenter: CGPoint(x: 17, y: 7.5),
        radius: dotRadius,
        startAngle: 0,
        endAngle: .pi * 2,
        clockwise: true
      ).fill()

      // Left PR trunk nodes.
      for centerY in [CGFloat(6.5), CGFloat(17.5)] {
        let node = UIBezierPath(
          arcCenter: CGPoint(x: 6.5, y: centerY),
          radius: 2.15,
          startAngle: 0,
          endAngle: .pi * 2,
          clockwise: true
        )
        node.lineWidth = strokeWidth
        if filled { node.fill() }
        node.stroke()
      }

      // Vertical PR stem.
      let stem = UIBezierPath()
      stem.move(to: CGPoint(x: 6.5, y: 8.65))
      stem.addLine(to: CGPoint(x: 6.5, y: 15.35))
      stem.lineWidth = strokeWidth
      stem.lineCapStyle = .round
      stem.stroke()

      // Connecting arc from bottom PR node up toward the Issue ring.
      let arc = UIBezierPath()
      arc.move(to: CGPoint(x: 8.65, y: 17.5))
      arc.addLine(to: CGPoint(x: 13.8, y: 17.5))
      arc.addArc(
        withCenter: CGPoint(x: 13.8, y: 14.3),
        radius: 3.2,
        startAngle: .pi / 2,
        endAngle: 0,
        clockwise: false
      )
      arc.addLine(to: CGPoint(x: 17, y: 12.5))
      arc.lineWidth = strokeWidth
      arc.lineCapStyle = .round
      arc.lineJoinStyle = .round
      arc.stroke()
    }.withRenderingMode(.alwaysTemplate)
  }

  private static func resolveIcon(
    symbol: String,
    customIcon: String?,
    filled: Bool,
    pullRequestIcon: UIImage?,
    issueIcon: UIImage?
  ) -> UIImage? {
    if customIcon == "pullRequest" { return pullRequestIcon }
    if customIcon == "issue" { return issueIcon }
    if customIcon == "track" { return renderTrackIcon(filled: filled) }
    return UIImage(systemName: symbol) ?? UIImage(systemName: "app")
  }
}
