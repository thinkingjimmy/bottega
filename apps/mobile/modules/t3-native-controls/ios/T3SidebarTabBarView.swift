import ExpoModulesCore
import UIKit

private final class WorkspaceTabBar: UITabBar {
  var onContentLayout: ((CGRect) -> Void)?

  override func layoutSubviews() {
    super.layoutSubviews()
    let row = currentTabRowRect()
    if !row.isNull { onContentLayout?(row) }
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    invalidateIntrinsicContentSize()
  }

  // bottega: Expose non-magnified tab buttons and row geometry for long-press hit testing.
  func currentTabButtons() -> [UIView] {
    // iOS 26.6 doesn't copy item identifiers onto its tab buttons; the bar holds no other controls.
    let identified = tabButtons(in: self) { $0.accessibilityIdentifier?.hasPrefix("workspace-tab-") == true }
    let candidates = identified.isEmpty ? tabButtons(in: self) { _ in true } : identified
    // Pressing a tab adds a magnified copy of the row for the glass lens, without identifiers.
    // bottega: Measure the actual glass row, ignoring the magnified copy.
    let buttons = candidates.filter {
      let size = convert($0.bounds, from: $0).size
      return abs(size.width - $0.bounds.width) < 1 && abs(size.height - $0.bounds.height) < 1
    }
    return buttons
  }

  func currentTabRowRect() -> CGRect {
    currentTabButtons().reduce(CGRect.null) { $0.union(convert($1.bounds, from: $1)) }
  }

  private func tabButtons(in view: UIView, matching match: (UIView) -> Bool) -> [UIView] {
    view.subviews.filter { !$0.isHidden }.flatMap { subview in
      if subview is UIControl, match(subview) { return [subview] }
      return tabButtons(in: subview, matching: match)
    }
  }
}

final class T3SidebarTabBarView: ExpoView, UITabBarDelegate {
  let onSelectionChange = EventDispatcher()
  // bottega: The separate compose button follows the tab row's height and baseline.
  let onTabRowLayout = EventDispatcher()
  // bottega: Report long-presses on customizable direct slots and Slot 4's E2 switcher.
  let onTabLongPress = EventDispatcher()
  private let tabBar = WorkspaceTabBar()
  private var lastTabRow: (height: CGFloat, bottom: CGFloat)?
  private var itemsByTab: [String: UITabBarItem] = [:]
  private var activeItemOrder: [String] = []
  private let dockHelper = T3HomeDockTabBarHelper()
  private var pullRequestIcon: UIImage?
  private var issueIcon: UIImage?
  var tabs = ["threads", "pullRequests", "issues", "usage", "settings"] {
    didSet { if tabs != oldValue && tabDescriptors.isEmpty { updateItems() } }
  }
  // bottega: Dynamic descriptors carry pinned App/Base icons and Slot 4's compact switcher chevron.
  var tabDescriptors: [[String: Any]] = [] { didSet { updateItems() } }
  var selectedTab = "threads" { didSet { updateSelection() } }
  // bottega: All workspace bars use the same cutout symbols and adaptive monochrome tint.
  var selectedColor: UIColor = .label { didSet { tabBar.tintColor = selectedColor } }
  var selectedSymbols: [String: String] = [:] {
    didSet {
      guard tabDescriptors.isEmpty else { return }
      for (tab, item) in itemsByTab where selectedSymbols[tab] != oldValue[tab] {
        item.selectedImage = tabIcon(selectedSymbols[tab].flatMap { UIImage(systemName: $0) })
      }
    }
  }
  var appearance = "light" {
    didSet { overrideUserInterfaceStyle = appearance == "dark" ? .dark : .light }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    tabBar.itemPositioning = .fill
    // iPad's regular bar uses a compressed inline row even with fill positioning.
    // This floating sidebar control needs the same full-size items as a phone bar.
    if #available(iOS 17.0, *) {
      tabBar.traitOverrides.horizontalSizeClass = .compact
    }
    tabBar.delegate = self
    tabBar.tintColor = selectedColor
    tabBar.translatesAutoresizingMaskIntoConstraints = false
    addSubview(tabBar)
    // bottega: Recognize long-press on individual tabs via T3HomeDockTabBarHelper.
    dockHelper.installLongPress(on: tabBar, target: self, action: #selector(handleTabLongPress(_:)))
    // bottega: The workspace gives the tab group its own frame at the leading edge.
    NSLayoutConstraint.activate([
      tabBar.leadingAnchor.constraint(equalTo: safeAreaLayoutGuide.leadingAnchor),
      tabBar.trailingAnchor.constraint(equalTo: safeAreaLayoutGuide.trailingAnchor),
      tabBar.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])
    tabBar.onContentLayout = { [weak self] frame in self?.publishTabRow(frame) }
    prepareItems()
    updateItems()
  }

  private func prepareItems() {
    let iconBundle = Bundle(for: Self.self).url(forResource: "T3NativeControlIcons", withExtension: "bundle").flatMap(Bundle.init(url:))
    pullRequestIcon = UIImage(named: "pull-request", in: iconBundle, compatibleWith: nil)?.withRenderingMode(.alwaysTemplate)
    issueIcon = UIImage(named: "issue", in: iconBundle, compatibleWith: nil)?.withRenderingMode(.alwaysTemplate)
    let labels = [
      "threads": "Chats", "pullRequests": "PRs", "issues": "Issues", "workflows": "Workflows",
      "usage": "Usage", "settings": "Settings",
    ]
    let symbols = [
      "threads": "text.bubble", "workflows": "point.3.connected.trianglepath.dotted",
      "usage": "chart.bar.xaxis", "settings": "gearshape",
    ]
    for (tab, label) in labels {
      let icon = tab == "pullRequests" ? pullRequestIcon : tab == "issues" ? issueIcon : UIImage(systemName: symbols[tab] ?? "circle")
      let item = UITabBarItem(title: nil, image: tabIcon(icon), tag: 0)
      item.accessibilityLabel = label
      item.accessibilityIdentifier = "workspace-tab-\(tab)"
      itemsByTab[tab] = item
    }
  }

  private func updateItems() {
    // bottega: Build UITabBarItems from dynamic descriptors when provided, delegating to T3HomeDockTabBarHelper.
    if !tabDescriptors.isEmpty {
      let built = dockHelper.buildDescriptors(
        tabDescriptors,
        pullRequestIcon: pullRequestIcon,
        issueIcon: issueIcon,
        standardIcon: tabIcon
      )
      itemsByTab = built.itemsByTab
      activeItemOrder = built.order
      tabBar.items = built.items
      updateSelection()
      return
    }
    // bottega: Clear cached descriptor geometry when falling back to static tab ids.
    dockHelper.resetLayoutCache()
    activeItemOrder = tabs
    tabBar.items = tabs.enumerated().compactMap { index, tab in
      guard let item = itemsByTab[tab] else { return nil }
      item.tag = index
      return item
    }
    updateSelection()
  }

  // bottega: Forward long-press anchor geometry to JS and suppress UIKit's tap selection through lift.
  @objc private func handleTabLongPress(_ gesture: UILongPressGestureRecognizer) {
    guard let payload = dockHelper.handleLongPress(
      gesture: gesture,
      tabBar: tabBar,
      buttons: tabBar.currentTabButtons(),
      rowRect: tabBar.currentTabRowRect(),
      hostView: self,
      itemOrder: activeItemOrder
    ) else {
      return
    }
    onTabLongPress(payload)
  }

  // bottega: Report vertical metrics only. The workspace positions the two controls independently.
  private func publishTabRow(_ frame: CGRect) {
    // bottega: Cache resting button frames before glass press scaling distorts hit testing.
    dockHelper.cacheRestingGeometry(
      buttons: tabBar.currentTabButtons(),
      rowRect: frame,
      in: tabBar,
      itemCount: activeItemOrder.count
    )
    guard frame.height > 0, bounds.height > 0 else { return }
    let bottom = bounds.maxY - convert(frame, from: tabBar).maxY
    if let lastTabRow, lastTabRow == (frame.height, bottom) { return }
    lastTabRow = (frame.height, bottom)
    onTabRowLayout(["height": frame.height, "bottom": bottom])
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    return tabBar.hitTest(convert(point, to: tabBar), with: event)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateSelection()
  }

  // Give symbols and bitmap assets the same image box; UIKit otherwise scales symbols independently.
  private func tabIcon(_ image: UIImage?) -> UIImage? {
    guard let image else { return nil }
    let canvas = CGSize(width: 28, height: 28)
    let scale = min(24 / image.size.width, 24 / image.size.height)
    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    return UIGraphicsImageRenderer(size: canvas).image { _ in
      image.draw(in: CGRect(x: (canvas.width - size.width) / 2, y: (canvas.height - size.height) / 2, width: size.width, height: size.height))
    }.withRenderingMode(.alwaysTemplate)
  }

  private func updateSelection() {
    guard let item = itemsByTab[selectedTab], tabBar.items?.contains(item) == true else { return }
    guard tabBar.selectedItem !== item else { return }
    tabBar.selectedItem = item
  }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    guard activeItemOrder.indices.contains(item.tag) else { return }
    let tabId = activeItemOrder[item.tag]
    // bottega: Delegate long-press suppression and transient App/Base selection restore to T3HomeDockTabBarHelper.
    guard dockHelper.handleSelection(tabId, restoreSelection: { [weak self] in self?.updateSelection() }) else {
      return
    }
    onSelectionChange(["tab": tabId])
  }
}
