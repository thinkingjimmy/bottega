// [INPUT]: Native UIKit UINavigationController interactive pop gestures, localized labels, action flags, and appearance theme.
// [OUTPUT]: Floating bottom-trailing Liquid Glass pills (upper Snooze, lower primary Settle/Reopen/Wake), 3-step haptics, snooze pop cancellation, and commit events.
// [POS]: Observes iOS full-screen/edge swipe-back on pushed Thread screens without replacing UIKit's native navigation transition.
// [PROTOCOL]: Update this header when making changes.

import ExpoModulesCore
import UIKit
import UIKit.UIGestureRecognizerSubclass

private enum SwipeBackTriageSlot: String {
  case snooze
  case primary
}

private enum SwipeBackTriageMetrics {
  static let revealStart: CGFloat = 20
  static let revealEnd: CGFloat = 68
  static let armMinReveal: CGFloat = 0.35
  static let pillHeight: CGFloat = 50
  static let pillGap: CGFloat = 10
  static let bottomOffset: CGFloat = 18
  static let trailingOffset: CGFloat = 16
  static let horizontalArmRatio: CGFloat = 0.48
  static let horizontalDisarmRatio: CGFloat = 0.40
  static let verticalIntentThreshold: CGFloat = 24
  static let verticalDisarmTopPadding: CGFloat = 28
  static let verticalDisarmBottomPadding: CGFloat = 24
  static let slotSwitchHysteresis: CGFloat = 6
  static let minPillWidth: CGFloat = 148
  static let maxPillWidth: CGFloat = 280
  static let leadingMarginReserve: CGFloat = 48
}

@MainActor
private final class BottegaSwipeBackReleaseGate: UIGestureRecognizer, UIGestureRecognizerDelegate {
  weak var owner: BottegaSwipeBackTriageObserverView?

  init(owner: BottegaSwipeBackTriageObserverView) {
    self.owner = owner
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesBegan = false
    delaysTouchesEnded = false
    delegate = self
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    true
  }

  // UIKit invokes shouldReceive(_ event:) on .possible recognizers before delivering touchesEnded
  // to active recognizers, allowing us to cancel the pop cleanly before UIKit commits it.
  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive event: UIEvent) -> Bool {
    if let touches = event.allTouches, touches.contains(where: { $0.phase == .ended }) {
      owner?.interceptReleaseBeforePopIfNeeded()
    }
    return true
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesEnded(touches, with: event)
    owner?.interceptReleaseBeforePopIfNeeded()
    state = .failed
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesCancelled(touches, with: event)
    state = .failed
  }
}

@MainActor
private final class BottegaSwipeBackPillView: UIView {
  private let shadowContainer = UIView()
  private let effectView: UIVisualEffectView
  private let solidFillView = UIView()
  private let iconBadge = UIView()
  private let iconView = UIImageView()
  private let idleLabel = UILabel()
  private let armedLabel = UILabel()
  private var widthConstraint: NSLayoutConstraint?

  private var isDark = false
  private var tone: String = "settle" // "snooze" | "settle" | "unsettle" | "unsnooze"
  private var isArmed = false
  private var isDimmed = false

  init() {
    if #available(iOS 26.0, *) {
      let glass = UIGlassEffect(style: .regular)
      glass.isInteractive = false
      effectView = UIVisualEffectView(effect: glass)
    } else {
      effectView = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))
    }
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    translatesAutoresizingMaskIntoConstraints = false

    shadowContainer.translatesAutoresizingMaskIntoConstraints = false
    shadowContainer.layer.shadowColor = UIColor.black.cgColor
    shadowContainer.layer.shadowOffset = CGSize(width: 0, height: 10)
    shadowContainer.layer.shadowRadius = 18
    shadowContainer.layer.shadowOpacity = 0.14
    addSubview(shadowContainer)

    effectView.translatesAutoresizingMaskIntoConstraints = false
    effectView.layer.cornerRadius = SwipeBackTriageMetrics.pillHeight / 2
    effectView.clipsToBounds = true
    shadowContainer.addSubview(effectView)

    solidFillView.translatesAutoresizingMaskIntoConstraints = false
    solidFillView.alpha = 0
    effectView.contentView.addSubview(solidFillView)

    iconBadge.translatesAutoresizingMaskIntoConstraints = false
    iconBadge.layer.cornerRadius = 15
    iconBadge.clipsToBounds = true

    iconView.translatesAutoresizingMaskIntoConstraints = false
    iconView.contentMode = .scaleAspectFit
    iconView.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 14, weight: .semibold)
    iconBadge.addSubview(iconView)

    let font = UIFont.systemFont(ofSize: 13.5, weight: .semibold)
    idleLabel.translatesAutoresizingMaskIntoConstraints = false
    idleLabel.font = font
    idleLabel.lineBreakMode = .byTruncatingTail
    idleLabel.adjustsFontSizeToFitWidth = true
    idleLabel.minimumScaleFactor = 0.85
    idleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

    armedLabel.translatesAutoresizingMaskIntoConstraints = false
    armedLabel.font = font
    armedLabel.alpha = 0
    armedLabel.lineBreakMode = .byTruncatingTail
    armedLabel.adjustsFontSizeToFitWidth = true
    armedLabel.minimumScaleFactor = 0.85
    armedLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

    let labelContainer = UIView()
    labelContainer.translatesAutoresizingMaskIntoConstraints = false
    labelContainer.addSubview(idleLabel)
    labelContainer.addSubview(armedLabel)

    let contentStack = UIStackView(arrangedSubviews: [iconBadge, labelContainer])
    contentStack.translatesAutoresizingMaskIntoConstraints = false
    contentStack.axis = .horizontal
    contentStack.alignment = .center
    contentStack.spacing = 9
    effectView.contentView.addSubview(contentStack)

    let widthConstraint = widthAnchor.constraint(equalToConstant: SwipeBackTriageMetrics.minPillWidth)
    self.widthConstraint = widthConstraint

    NSLayoutConstraint.activate([
      heightAnchor.constraint(equalToConstant: SwipeBackTriageMetrics.pillHeight),
      widthConstraint,
      shadowContainer.leadingAnchor.constraint(equalTo: leadingAnchor),
      shadowContainer.trailingAnchor.constraint(equalTo: trailingAnchor),
      shadowContainer.topAnchor.constraint(equalTo: topAnchor),
      shadowContainer.bottomAnchor.constraint(equalTo: bottomAnchor),
      effectView.leadingAnchor.constraint(equalTo: shadowContainer.leadingAnchor),
      effectView.trailingAnchor.constraint(equalTo: shadowContainer.trailingAnchor),
      effectView.topAnchor.constraint(equalTo: shadowContainer.topAnchor),
      effectView.bottomAnchor.constraint(equalTo: shadowContainer.bottomAnchor),
      solidFillView.leadingAnchor.constraint(equalTo: effectView.contentView.leadingAnchor),
      solidFillView.trailingAnchor.constraint(equalTo: effectView.contentView.trailingAnchor),
      solidFillView.topAnchor.constraint(equalTo: effectView.contentView.topAnchor),
      solidFillView.bottomAnchor.constraint(equalTo: effectView.contentView.bottomAnchor),
      iconBadge.widthAnchor.constraint(equalToConstant: 30),
      iconBadge.heightAnchor.constraint(equalToConstant: 30),
      iconView.centerXAnchor.constraint(equalTo: iconBadge.centerXAnchor),
      iconView.centerYAnchor.constraint(equalTo: iconBadge.centerYAnchor),
      idleLabel.leadingAnchor.constraint(equalTo: labelContainer.leadingAnchor),
      idleLabel.trailingAnchor.constraint(lessThanOrEqualTo: labelContainer.trailingAnchor),
      idleLabel.topAnchor.constraint(equalTo: labelContainer.topAnchor),
      idleLabel.bottomAnchor.constraint(equalTo: labelContainer.bottomAnchor),
      armedLabel.leadingAnchor.constraint(equalTo: labelContainer.leadingAnchor),
      armedLabel.trailingAnchor.constraint(lessThanOrEqualTo: labelContainer.trailingAnchor),
      armedLabel.topAnchor.constraint(equalTo: labelContainer.topAnchor),
      armedLabel.bottomAnchor.constraint(equalTo: labelContainer.bottomAnchor),
      contentStack.leadingAnchor.constraint(equalTo: effectView.contentView.leadingAnchor, constant: 10),
      contentStack.trailingAnchor.constraint(equalTo: effectView.contentView.trailingAnchor, constant: -14),
      contentStack.centerYAnchor.constraint(equalTo: effectView.contentView.centerYAnchor),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  func configure(
    idleText: String,
    armedText: String,
    symbolName: String,
    tone: String,
    isDark: Bool
  ) {
    self.tone = tone
    self.isDark = isDark
    idleLabel.text = idleText
    armedLabel.text = armedText
    iconView.image = UIImage(systemName: symbolName)
    overrideUserInterfaceStyle = isDark ? .dark : .light
    applyColors()
  }

  func preferredPillWidth(maxWidth: CGFloat) -> CGFloat {
    let idleWidth = idleLabel.intrinsicContentSize.width
    let armedWidth = armedLabel.intrinsicContentSize.width
    // leading(10) + icon(30) + gap(9) + label + trailing(14) + safety(6)
    let natural = ceil(max(idleWidth, armedWidth)) + 69
    return min(maxWidth, max(SwipeBackTriageMetrics.minPillWidth, natural))
  }

  func setPillWidth(_ width: CGFloat) {
    widthConstraint?.constant = width
  }

  func setState(armed: Bool, dimmed: Bool, isRTL: Bool, animated: Bool) {
    let changed = armed != isArmed || dimmed != isDimmed
    isArmed = armed
    isDimmed = dimmed
    let apply = {
      self.applyColors()
      self.solidFillView.alpha = armed ? 1 : 0
      self.idleLabel.alpha = armed ? 0 : 1
      self.armedLabel.alpha = armed ? 1 : 0
      self.alpha = dimmed ? 0.56 : 1

      if UIAccessibility.isReduceMotionEnabled {
        self.transform = .identity
        self.iconBadge.transform = .identity
      } else if armed {
        let shiftX: CGFloat = isRTL ? 6 : -6
        self.transform = CGAffineTransform(translationX: shiftX, y: 0).scaledBy(x: 1.06, y: 1.06)
        self.iconBadge.transform =
          self.tone == "snooze"
          ? CGAffineTransform(scaleX: 1.08, y: 1.08).rotated(by: -0.16)
          : CGAffineTransform(scaleX: 1.08, y: 1.08)
      } else if dimmed {
        let shiftX: CGFloat = isRTL ? -2 : 2
        self.transform = CGAffineTransform(translationX: shiftX, y: 0).scaledBy(x: 0.95, y: 0.95)
        self.iconBadge.transform = .identity
      } else {
        self.transform = .identity
        self.iconBadge.transform = .identity
      }
    }

    if animated && changed && !UIAccessibility.isReduceMotionEnabled {
      UIView.animate(
        withDuration: 0.2,
        delay: 0,
        usingSpringWithDamping: 0.78,
        initialSpringVelocity: 0.4,
        options: [.beginFromCurrentState, .allowUserInteraction],
        animations: apply
      )
    } else {
      apply()
    }
  }

  private func applyColors() {
    let accentBg = isDark
      ? UIColor(red: 0.98, green: 0.98, blue: 0.98, alpha: 1) // #fafafa
      : UIColor(red: 0.09, green: 0.09, blue: 0.09, alpha: 1) // #171717
    let accentFg = isDark
      ? UIColor(red: 0.067, green: 0.067, blue: 0.067, alpha: 1) // #111111
      : UIColor(red: 0.98, green: 0.98, blue: 0.98, alpha: 1) // #fafafa
    let normalFg = isDark
      ? UIColor(red: 0.98, green: 0.98, blue: 0.98, alpha: 1)
      : UIColor(red: 0.039, green: 0.039, blue: 0.039, alpha: 1)

    let onDarkSurface = isArmed ? !isDark : isDark
    let sky = onDarkSurface
      ? UIColor(red: 0.22, green: 0.741, blue: 0.973, alpha: 1) // #38bdf8
      : UIColor(red: 0.008, green: 0.518, blue: 0.78, alpha: 1) // #0284c7
    let success = onDarkSurface
      ? UIColor(red: 0, green: 0.831, blue: 0.573, alpha: 1) // #00d492
      : UIColor(red: 0, green: 0.478, blue: 0.333, alpha: 1) // #007a55
    let neutralTint = onDarkSurface
      ? UIColor(white: 0.85, alpha: 1)
      : UIColor(white: 0.26, alpha: 1)

    let semanticTint: UIColor
    switch tone {
    case "snooze", "unsnooze":
      semanticTint = sky
    case "settle":
      semanticTint = success
    default:
      semanticTint = neutralTint
    }

    solidFillView.backgroundColor = accentBg
    idleLabel.textColor = normalFg
    armedLabel.textColor = accentFg
    iconView.tintColor = semanticTint
    iconBadge.backgroundColor = semanticTint.withAlphaComponent(
      isArmed ? (onDarkSurface ? 0.22 : 0.14) : (isDark ? 0.18 : 0.11)
    )

    let scale = traitCollection.displayScale > 0 ? traitCollection.displayScale : 2.0
    effectView.layer.borderWidth = isArmed ? 0 : (1.0 / scale)
    effectView.layer.borderColor = (isDark ? UIColor.white : UIColor.black)
      .withAlphaComponent(isDark ? 0.14 : 0.09)
      .cgColor
    shadowContainer.layer.shadowOpacity = isArmed ? (isDark ? 0.42 : 0.24) : (isDark ? 0.32 : 0.13)
  }
}

@MainActor
private final class BottegaSwipeBackTriageOverlayView: UIView {
  private let stackView = UIStackView()
  private let snoozePill = BottegaSwipeBackPillView()
  private let primaryPill = BottegaSwipeBackPillView()

  init() {
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    translatesAutoresizingMaskIntoConstraints = false
    alpha = 0

    stackView.translatesAutoresizingMaskIntoConstraints = false
    stackView.axis = .vertical
    stackView.alignment = .trailing
    stackView.spacing = SwipeBackTriageMetrics.pillGap
    stackView.addArrangedSubview(snoozePill)
    stackView.addArrangedSubview(primaryPill)
    addSubview(stackView)

    NSLayoutConstraint.activate([
      stackView.trailingAnchor.constraint(
        equalTo: trailingAnchor,
        constant: -SwipeBackTriageMetrics.trailingOffset
      ),
      stackView.bottomAnchor.constraint(
        equalTo: safeAreaLayoutGuide.bottomAnchor,
        constant: -SwipeBackTriageMetrics.bottomOffset
      ),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    updateUnifiedPillWidth(availableWidth: bounds.width)
  }

  private func updateUnifiedPillWidth(availableWidth: CGFloat) {
    let budget = availableWidth > 0
      ? availableWidth - SwipeBackTriageMetrics.trailingOffset * 2 - SwipeBackTriageMetrics.leadingMarginReserve
      : SwipeBackTriageMetrics.maxPillWidth
    let maxWidth = max(SwipeBackTriageMetrics.minPillWidth, min(SwipeBackTriageMetrics.maxPillWidth, budget))
    var unifiedWidth = SwipeBackTriageMetrics.minPillWidth
    if !snoozePill.isHidden {
      unifiedWidth = max(unifiedWidth, snoozePill.preferredPillWidth(maxWidth: maxWidth))
    }
    if !primaryPill.isHidden {
      unifiedWidth = max(unifiedWidth, primaryPill.preferredPillWidth(maxWidth: maxWidth))
    }
    snoozePill.setPillWidth(unifiedWidth)
    primaryPill.setPillWidth(unifiedWidth)
  }

  func configure(
    snoozeEnabled: Bool,
    snoozeLabel: String,
    snoozeArmedLabel: String,
    primaryEnabled: Bool,
    primaryLabel: String,
    primaryArmedLabel: String,
    primarySymbol: String,
    primaryTone: String,
    isDark: Bool,
    availableWidth: CGFloat
  ) {
    snoozePill.isHidden = !snoozeEnabled
    primaryPill.isHidden = !primaryEnabled

    if snoozeEnabled {
      snoozePill.configure(
        idleText: snoozeLabel,
        armedText: snoozeArmedLabel,
        symbolName: "clock",
        tone: "snooze",
        isDark: isDark
      )
    }
    if primaryEnabled {
      primaryPill.configure(
        idleText: primaryLabel,
        armedText: primaryArmedLabel,
        symbolName: primarySymbol,
        tone: primaryTone,
        isDark: isDark
      )
    }

    updateUnifiedPillWidth(availableWidth: availableWidth > 0 ? availableWidth : bounds.width)
  }

  func update(reveal: CGFloat, armed: SwipeBackTriageSlot?, isRTL: Bool, animatedPillChange: Bool) {
    let clamped = max(0, min(1, reveal))
    alpha = clamped
    if UIAccessibility.isReduceMotionEnabled {
      stackView.transform = .identity
    } else {
      let shiftX = (1 - clamped) * (isRTL ? -24 : 24)
      let shiftY = (1 - clamped) * 18
      let scale = 0.86 + 0.14 * clamped
      stackView.transform = CGAffineTransform(translationX: shiftX, y: shiftY).scaledBy(x: scale, y: scale)
    }
    snoozePill.setState(
      armed: armed == .snooze,
      dimmed: armed == .primary,
      isRTL: isRTL,
      animated: animatedPillChange
    )
    primaryPill.setState(
      armed: armed == .primary,
      dimmed: armed == .snooze,
      isRTL: isRTL,
      animated: animatedPillChange
    )
  }

  func dismiss(animated: Bool, completion: @escaping () -> Void) {
    if !animated || UIAccessibility.isReduceMotionEnabled || alpha <= 0.01 {
      alpha = 0
      completion()
      return
    }
    UIView.animate(
      withDuration: 0.18,
      delay: 0,
      options: [.beginFromCurrentState, .curveEaseOut],
      animations: {
        self.alpha = 0
        self.stackView.transform = CGAffineTransform(translationX: 0, y: 16).scaledBy(x: 0.88, y: 0.88)
      },
      completion: { _ in
        self.stackView.transform = .identity
        completion()
      }
    )
  }
}

/// Observes the owning UINavigationController's interactive pop gesture (edge and iOS 26 full-screen
/// content pop) to present bottom-trailing stacked Snooze / Settle pills and dispatch the release action.
final class BottegaSwipeBackTriageObserverView: ExpoView {
  let onCommit = EventDispatcher()

  var enabled = false { didSet { syncAttachment() } }
  var snoozeEnabled = false {
    didSet {
      syncAttachment()
      syncOverlayConfig()
    }
  }
  var snoozeLabel = "Snooze" { didSet { syncOverlayConfig() } }
  var snoozeArmedLabel = "Release to snooze" { didSet { syncOverlayConfig() } }
  var primaryEnabled = false {
    didSet {
      syncAttachment()
      syncOverlayConfig()
    }
  }
  var primaryLabel = "Settle" { didSet { syncOverlayConfig() } }
  var primaryArmedLabel = "Release to settle" { didSet { syncOverlayConfig() } }
  var primarySymbol = "checkmark" { didSet { syncOverlayConfig() } }
  var primaryTone = "settle" { didSet { syncOverlayConfig() } }
  var appearance = "light" { didSet { syncOverlayConfig() } }

  private weak var hostViewController: UIViewController?
  private weak var observedNavigationController: UINavigationController?
  private weak var observedEdgeGesture: UIGestureRecognizer?
  private weak var observedContentGesture: UIGestureRecognizer?
  private weak var activePopGesture: UIGestureRecognizer?
  private var releaseGate: BottegaSwipeBackReleaseGate?
  private var overlayView: BottegaSwipeBackTriageOverlayView?

  private var isTrackingPop = false
  private var startLocation: CGPoint = .zero
  private var armedSlot: SwipeBackTriageSlot?
  private var interceptedSnoozeRelease = false

  private let mediumImpact = UIImpactFeedbackGenerator(style: .medium)
  private let lightImpact = UIImpactFeedbackGenerator(style: .light)
  private let selectionFeedback = UISelectionFeedbackGenerator()
  private let notificationFeedback = UINotificationFeedbackGenerator()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
  }

  deinit {
    MainActor.assumeIsolated { detach() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      detach()
    } else {
      syncAttachment()
      DispatchQueue.main.async { [weak self] in
        self?.syncAttachment()
      }
    }
  }

  override func didMoveToSuperview() {
    super.didMoveToSuperview()
    if window != nil {
      syncAttachment()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if window != nil && observedNavigationController == nil && hasAnyAction {
      syncAttachment()
    }
  }

  private var hasAnyAction: Bool {
    enabled && (snoozeEnabled || primaryEnabled)
  }

  private func syncAttachment() {
    guard window != nil, hasAnyAction,
      let host = findHostViewController(),
      let nav = host.navigationController
    else {
      detach()
      return
    }
    if observedNavigationController === nav && hostViewController === host {
      syncOverlayConfig()
      return
    }
    detach()
    hostViewController = host
    observedNavigationController = nav

    if let edge = nav.interactivePopGestureRecognizer {
      edge.addTarget(self, action: #selector(handlePopGesture(_:)))
      observedEdgeGesture = edge
    }
    if #available(iOS 26.0, *), let content = nav.interactiveContentPopGestureRecognizer {
      content.addTarget(self, action: #selector(handlePopGesture(_:)))
      observedContentGesture = content
    }

    let gate = BottegaSwipeBackReleaseGate(owner: self)
    // Attach to host.view (deeper than nav.view) so touchesEnded reaches our gate before
    // nav.view's interactive pop gesture recognizer commits the transition.
    host.view.addGestureRecognizer(gate)
    releaseGate = gate
  }

  private func detach() {
    observedEdgeGesture?.removeTarget(self, action: #selector(handlePopGesture(_:)))
    observedContentGesture?.removeTarget(self, action: #selector(handlePopGesture(_:)))
    observedEdgeGesture = nil
    observedContentGesture = nil
    activePopGesture = nil
    if let gate = releaseGate {
      gate.view?.removeGestureRecognizer(gate)
      releaseGate = nil
    }
    removeOverlayImmediately()
    isTrackingPop = false
    armedSlot = nil
    interceptedSnoozeRelease = false
    hostViewController = nil
    observedNavigationController = nil
  }

  private func syncOverlayConfig() {
    overlayView?.configure(
      snoozeEnabled: snoozeEnabled,
      snoozeLabel: snoozeLabel,
      snoozeArmedLabel: snoozeArmedLabel,
      primaryEnabled: primaryEnabled,
      primaryLabel: primaryLabel,
      primaryArmedLabel: primaryArmedLabel,
      primarySymbol: primarySymbol,
      primaryTone: primaryTone,
      isDark: appearance == "dark",
      availableWidth: observedNavigationController?.view.bounds.width ?? bounds.width
    )
  }

  private func ensureOverlayMounted(in navView: UIView) -> BottegaSwipeBackTriageOverlayView {
    if let existing = overlayView, existing.superview === navView {
      navView.bringSubviewToFront(existing)
      return existing
    }
    removeOverlayImmediately()
    let overlay = BottegaSwipeBackTriageOverlayView()
    navView.addSubview(overlay)
    NSLayoutConstraint.activate([
      overlay.leadingAnchor.constraint(equalTo: navView.leadingAnchor),
      overlay.trailingAnchor.constraint(equalTo: navView.trailingAnchor),
      overlay.topAnchor.constraint(equalTo: navView.topAnchor),
      overlay.bottomAnchor.constraint(equalTo: navView.bottomAnchor),
    ])
    overlayView = overlay
    syncOverlayConfig()
    navView.layoutIfNeeded()
    return overlay
  }

  private func removeOverlayImmediately() {
    overlayView?.removeFromSuperview()
    overlayView = nil
  }

  private func isController(
    _ candidate: UIViewController,
    sameOrDescendantOf ancestor: UIViewController,
    stopAt nav: UINavigationController
  ) -> Bool {
    if candidate === ancestor { return true }
    var current: UIViewController? = candidate
    while let parent = current?.parent {
      if parent === ancestor { return true }
      if parent === nav { break }
      current = parent
    }
    return false
  }

  private func isHostPopping(in nav: UINavigationController) -> Bool {
    guard let host = hostViewController else { return false }
    // On .began, UIKit's own target has already started the interactive pop and removed the
    // popping controller from nav.viewControllers; check transitionCoordinator's .from VC first.
    if let fromVC = nav.transitionCoordinator?.viewController(forKey: .from),
      isController(host, sameOrDescendantOf: fromVC, stopAt: nav)
    {
      return true
    }
    if nav.viewControllers.count > 1,
      let top = nav.topViewController,
      isController(host, sameOrDescendantOf: top, stopAt: nav)
    {
      return true
    }
    return false
  }

  fileprivate func interceptReleaseBeforePopIfNeeded() {
    guard isTrackingPop,
      !interceptedSnoozeRelease,
      armedSlot == .snooze,
      let gesture = activePopGesture,
      gesture.state == .began || gesture.state == .changed
    else {
      return
    }
    // Cancel UIKit's interactive pop right before touchesEnded reaches the pop recognizer so
    // the Thread screen springs back cleanly and hosts MobileSnoozeSheet without popping early.
    interceptedSnoozeRelease = true
    gesture.isEnabled = false
    gesture.isEnabled = true
  }

  @objc private func handlePopGesture(_ gesture: UIGestureRecognizer) {
    guard hasAnyAction, let nav = observedNavigationController, let navView = nav.view else {
      return
    }

    switch gesture.state {
    case .began:
      guard isHostPopping(in: nav) else { return }
      isTrackingPop = true
      activePopGesture = gesture
      startLocation = gesture.location(in: navView)
      armedSlot = nil
      interceptedSnoozeRelease = false
      mediumImpact.prepare()
      lightImpact.prepare()
      selectionFeedback.prepare()
      notificationFeedback.prepare()
      let overlay = ensureOverlayMounted(in: navView)
      let isRTL = navView.effectiveUserInterfaceLayoutDirection == .rightToLeft
      overlay.update(reveal: 0, armed: nil, isRTL: isRTL, animatedPillChange: false)

    case .changed:
      guard isTrackingPop, activePopGesture === gesture else { return }
      let bounds = navView.bounds
      guard bounds.width > 0, bounds.height > 0 else { return }
      let isRTL = navView.effectiveUserInterfaceLayoutDirection == .rightToLeft
      let location = gesture.location(in: navView)
      let deltaX = location.x - startLocation.x
      let dx = isRTL ? -deltaX : deltaX
      let (reveal, nextArmed) = evaluateGesture(
        x: location.x,
        y: location.y,
        startY: startLocation.y,
        dx: dx,
        width: bounds.width,
        height: bounds.height,
        safeBottom: navView.safeAreaInsets.bottom,
        isRTL: isRTL,
        previousArmed: armedSlot
      )

      let previousArmed = armedSlot
      armedSlot = nextArmed
      if nextArmed != previousArmed {
        if nextArmed != nil && previousArmed != nil {
          selectionFeedback.selectionChanged()
          selectionFeedback.prepare()
        } else if nextArmed != nil {
          mediumImpact.impactOccurred()
          mediumImpact.prepare()
        } else {
          lightImpact.impactOccurred()
          lightImpact.prepare()
        }
      }

      let overlay = ensureOverlayMounted(in: navView)
      overlay.update(reveal: reveal, armed: nextArmed, isRTL: isRTL, animatedPillChange: nextArmed != previousArmed)

    case .ended, .cancelled, .failed:
      guard isTrackingPop, activePopGesture === gesture else { return }
      let committedSlot = armedSlot
      let wasInterceptedSnooze = interceptedSnoozeRelease
      let wasEnded = gesture.state == .ended
      isTrackingPop = false
      activePopGesture = nil
      armedSlot = nil
      interceptedSnoozeRelease = false

      if let overlay = overlayView {
        overlay.dismiss(animated: true) { [weak self, weak overlay] in
          if self?.overlayView === overlay {
            self?.removeOverlayImmediately()
          }
        }
      }

      if wasInterceptedSnooze {
        selectionFeedback.selectionChanged()
        // Wait for UIKit's cancelled pop transition to finish settling before JS presents
        // MobileSnoozeSheet so UIKit never drops the modal during an in-flight transition.
        if let coordinator = nav.transitionCoordinator {
          coordinator.animate(alongsideTransition: nil) { [weak self] _ in
            self?.onCommit(["action": SwipeBackTriageSlot.snooze.rawValue, "popped": false])
          }
        } else {
          onCommit(["action": SwipeBackTriageSlot.snooze.rawValue, "popped": false])
        }
        return
      }

      if wasEnded, let committedSlot {
        if committedSlot == .snooze {
          // Fallback if release gate did not fire before .ended: report actual pop outcome.
          selectionFeedback.selectionChanged()
          dispatchCommit(slot: .snooze, in: nav)
        } else {
          notificationFeedback.notificationOccurred(.success)
          dispatchCommit(slot: .primary, in: nav)
        }
      }

    default:
      break
    }
  }

  private func dispatchCommit(slot: SwipeBackTriageSlot, in nav: UINavigationController) {
    if let coordinator = nav.transitionCoordinator {
      let emitAfterSettle = { [weak self] (popped: Bool) in
        if popped {
          self?.onCommit(["action": slot.rawValue, "popped": true])
        } else {
          // Wait until UIKit finishes cancelling the interactive pop before JS triggers a follow-up pop or sheet.
          coordinator.animate(alongsideTransition: nil) { [weak self] _ in
            self?.onCommit(["action": slot.rawValue, "popped": false])
          }
        }
      }
      if coordinator.isInteractive {
        coordinator.notifyWhenInteractionChanges { context in
          emitAfterSettle(!context.isCancelled)
        }
      } else {
        emitAfterSettle(!coordinator.isCancelled)
      }
      return
    }
    let stillInStack = hostViewController.map { nav.viewControllers.contains($0) } ?? false
    onCommit(["action": slot.rawValue, "popped": !stillInStack])
  }

  private func evaluateGesture(
    x: CGFloat,
    y: CGFloat,
    startY: CGFloat,
    dx: CGFloat,
    width: CGFloat,
    height: CGFloat,
    safeBottom: CGFloat,
    isRTL: Bool,
    previousArmed: SwipeBackTriageSlot?
  ) -> (CGFloat, SwipeBackTriageSlot?) {
    let clampedT = max(0, min(1, (max(0, dx) - SwipeBackTriageMetrics.revealStart) / (SwipeBackTriageMetrics.revealEnd - SwipeBackTriageMetrics.revealStart)))
    let reveal = clampedT * clampedT * (3 - 2 * clampedT)
    guard reveal >= SwipeBackTriageMetrics.armMinReveal else {
      return (reveal, nil)
    }

    let progressX = isRTL ? (width - x) : x
    let bottomAnchorY = height - max(0, safeBottom) - SwipeBackTriageMetrics.bottomOffset
    let hasBoth = snoozeEnabled && primaryEnabled
    let stackHeight = hasBoth
      ? SwipeBackTriageMetrics.pillHeight * 2 + SwipeBackTriageMetrics.pillGap
      : SwipeBackTriageMetrics.pillHeight
    let stackTopY = bottomAnchorY - stackHeight
    let disarmTopY = stackTopY - SwipeBackTriageMetrics.verticalDisarmTopPadding
    let disarmBottomY = bottomAnchorY + SwipeBackTriageMetrics.verticalDisarmBottomPadding
    let splitY = bottomAnchorY - SwipeBackTriageMetrics.pillHeight - SwipeBackTriageMetrics.pillGap / 2

    let armMinX = width * SwipeBackTriageMetrics.horizontalArmRatio
    let disarmMinX = width * SwipeBackTriageMetrics.horizontalDisarmRatio

    if previousArmed == nil {
      if progressX < armMinX
        || y < stackTopY
        || y > bottomAnchorY
        || abs(y - startY) < SwipeBackTriageMetrics.verticalIntentThreshold
      {
        return (reveal, nil)
      }
      if !hasBoth {
        return (reveal, snoozeEnabled ? .snooze : .primary)
      }
      return (reveal, y <= splitY ? .snooze : .primary)
    }

    if progressX < disarmMinX || y < disarmTopY || y > disarmBottomY {
      return (reveal, nil)
    }
    if !hasBoth {
      return (reveal, snoozeEnabled ? .snooze : .primary)
    }
    if previousArmed == .snooze && y > splitY + SwipeBackTriageMetrics.slotSwitchHysteresis {
      return (reveal, .primary)
    }
    if previousArmed == .primary && y < splitY - SwipeBackTriageMetrics.slotSwitchHysteresis {
      return (reveal, .snooze)
    }
    return (reveal, previousArmed)
  }

  private func findHostViewController() -> UIViewController? {
    var responder: UIResponder? = next
    while let current = responder {
      if let viewController = current as? UIViewController {
        return viewController
      }
      responder = current.next
    }
    return nil
  }
}
