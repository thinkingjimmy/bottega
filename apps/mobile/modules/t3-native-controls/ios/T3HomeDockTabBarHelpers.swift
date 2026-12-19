/**
 * [INPUT]: Fixed iOS home dock tab descriptors and bundled Issue fallback icon.
 * [OUTPUT]: Built UITabBarItems with SF-calibrated Space (3 rounded squares + 1 circle) and Pull Request outline/filled icons.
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
    pullRequestIcon _: UIImage?,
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
        issueIcon: issueIcon
      )
      let selectedImage: UIImage?
      if let selectedSymbol {
        selectedImage = Self.resolveIcon(
          symbol: selectedSymbol,
          customIcon: customIcon,
          filled: true,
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

  static func renderSpaceIcon(filled: Bool) -> UIImage {
    let size = CGSize(width: 24, height: 24)
    return UIGraphicsImageRenderer(size: size).image { _ in
      UIColor.black.setStroke()
      UIColor.black.setFill()

      if filled {
        let squares = [
          CGRect(x: 1.7, y: 1.7, width: 9.2, height: 9.2),
          CGRect(x: 13.1, y: 1.7, width: 9.2, height: 9.2),
          CGRect(x: 1.7, y: 13.1, width: 9.2, height: 9.2),
        ]
        for rect in squares {
          UIBezierPath(roundedRect: rect, cornerRadius: 2.5).fill()
        }
        UIBezierPath(
          arcCenter: CGPoint(x: 17.7, y: 17.7),
          radius: 4.7,
          startAngle: 0,
          endAngle: .pi * 2,
          clockwise: true
        ).fill()
        return
      }

      let strokeWidth: CGFloat = 1.58
      let squares = [
        CGRect(x: 2.3, y: 2.3, width: 7.9, height: 7.9),
        CGRect(x: 13.8, y: 2.3, width: 7.9, height: 7.9),
        CGRect(x: 2.3, y: 13.8, width: 7.9, height: 7.9),
      ]
      for rect in squares {
        let path = UIBezierPath(roundedRect: rect, cornerRadius: 2.0)
        path.lineWidth = strokeWidth
        path.stroke()
      }
      let circle = UIBezierPath(
        arcCenter: CGPoint(x: 17.75, y: 17.75),
        radius: 4.05,
        startAngle: 0,
        endAngle: .pi * 2,
        clockwise: true
      )
      circle.lineWidth = strokeWidth
      circle.stroke()
    }.withRenderingMode(.alwaysTemplate)
  }

  static func renderPullRequestIcon(filled: Bool) -> UIImage {
    let size = CGSize(width: 24, height: 24)
    let strokeWidth: CGFloat = filled ? 1.92 : 1.62
    let nodeRadius: CGFloat = filled ? 3.45 : 2.55
    return UIGraphicsImageRenderer(size: size).image { _ in
      UIColor.black.setStroke()
      UIColor.black.setFill()

      let nodes = [
        CGPoint(x: 5.6, y: 4.6),
        CGPoint(x: 5.6, y: 19.4),
        CGPoint(x: 18.4, y: 19.4),
      ]
      for center in nodes {
        let node = UIBezierPath(
          arcCenter: center,
          radius: nodeRadius,
          startAngle: 0,
          endAngle: .pi * 2,
          clockwise: true
        )
        if filled {
          node.fill()
        } else {
          node.lineWidth = strokeWidth
          node.stroke()
        }
      }

      let stem = UIBezierPath()
      stem.move(to: CGPoint(x: 5.6, y: 7.15))
      stem.addLine(to: CGPoint(x: 5.6, y: 16.85))
      stem.lineWidth = strokeWidth
      stem.lineCapStyle = .round
      stem.stroke()

      let branch = UIBezierPath()
      branch.move(to: CGPoint(x: 18.4, y: 16.85))
      branch.addLine(to: CGPoint(x: 18.4, y: 8.4))
      branch.addArc(
        withCenter: CGPoint(x: 14.6, y: 8.4),
        radius: 3.8,
        startAngle: 0,
        endAngle: -.pi / 2,
        clockwise: false
      )
      branch.addLine(to: CGPoint(x: 11.4, y: 4.6))
      branch.lineWidth = strokeWidth
      branch.lineCapStyle = .round
      branch.lineJoinStyle = .round
      branch.stroke()

      let chevron = UIBezierPath()
      chevron.move(to: CGPoint(x: 13.8, y: 2.2))
      chevron.addLine(to: CGPoint(x: 11.0, y: 4.6))
      chevron.addLine(to: CGPoint(x: 13.8, y: 7.0))
      chevron.lineWidth = strokeWidth
      chevron.lineCapStyle = .round
      chevron.lineJoinStyle = .round
      chevron.stroke()
    }.withRenderingMode(.alwaysTemplate)
  }

  private static func resolveIcon(
    symbol: String,
    customIcon: String?,
    filled: Bool,
    issueIcon: UIImage?
  ) -> UIImage? {
    if customIcon == "space" { return renderSpaceIcon(filled: filled) }
    if customIcon == "track" || customIcon == "pullRequest" {
      return renderPullRequestIcon(filled: filled)
    }
    if customIcon == "issue" {
      let sfName = filled ? "smallcircle.filled.circle.fill" : "smallcircle.filled.circle"
      return UIImage(systemName: sfName) ?? issueIcon
    }
    return UIImage(systemName: symbol) ?? UIImage(systemName: "app")
  }
}
