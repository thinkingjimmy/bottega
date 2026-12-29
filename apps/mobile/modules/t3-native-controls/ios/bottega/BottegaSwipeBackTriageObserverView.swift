// [INPUT]: Native UIKit UINavigationController interactive pop gestures, localized action verbs, flags, and appearance theme.
// [OUTPUT]: Tight bottom-trailing quarter-arc Liquid Glass icon orbs (70° Snooze, 20° primary Settle/Reopen/Wake) with Style C leftward pill morph, window-level snooze pop cancellation, and commit events.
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
  static let orbSize: CGFloat = 56
  static let orbArmedHeight: CGFloat = 58
  static let radialRadius: CGFloat = 114
  static let singleOrbRadius: CGFloat = 76
  static let pivotTrailingOffset: CGFloat = 8
  static let pivotBottomOffset: CGFloat = 16
  static let verticalIntentThreshold: CGFloat = 24
  static let orbHitRadius: CGFloat = 46
  static let orbKeepRadius: CGFloat = 70
  static let orbSwitchRadius: CGFloat = 42
  static let snoozeArcRad: CGFloat = 70 * .pi / 180
  static let primaryArcRad: CGFloat = 20 * .pi / 180
  static let singleArcRad: CGFloat = 45 * .pi / 180
  static let minExpandedWidth: CGFloat = 96
  static let maxExpandedWidth: CGFloat = 260
  static let leadingEdgeMargin: CGFloat = 16
  static let labelLeadingPad: CGFloat = 18
  static let labelTrailingInset: CGFloat = 48
}

private struct SwipeBackOrbLayout {
  let pivot: CGPoint
  let snoozeCenter: CGPoint?
  let primaryCenter: CGPoint?

  static func compute(
    width: CGFloat,
    height: CGFloat,
    safeBottom: CGFloat,
    isRTL: Bool,
    hasSnooze: Bool,
    hasPrimary: Bool
  ) -> SwipeBackOrbLayout {
    let pivotX = isRTL
      ? SwipeBackTriageMetrics.pivotTrailingOffset
      : width - SwipeBackTriageMetrics.pivotTrailingOffset
    let pivotY = height - max(0, safeBottom) - SwipeBackTriageMetrics.pivotBottomOffset
    let pivot = CGPoint(x: pivotX, y: pivotY)
    let inwardSign: CGFloat = isRTL ? 1 : -1

    func point(angle: CGFloat, radius: CGFloat) -> CGPoint {
      CGPoint(
        x: pivotX + inwardSign * radius * cos(angle),
        y: pivotY - radius * sin(angle)
      )
    }

    if hasSnooze && hasPrimary {
      return SwipeBackOrbLayout(
        pivot: pivot,
        snoozeCenter: point(
          angle: SwipeBackTriageMetrics.snoozeArcRad,
          radius: SwipeBackTriageMetrics.radialRadius
        ),
        primaryCenter: point(
          angle: SwipeBackTriageMetrics.primaryArcRad,
          radius: SwipeBackTriageMetrics.radialRadius
        )
      )
    }
    if hasSnooze {
      return SwipeBackOrbLayout(
        pivot: pivot,
        snoozeCenter: point(
          angle: SwipeBackTriageMetrics.singleArcRad,
          radius: SwipeBackTriageMetrics.singleOrbRadius
        ),
        primaryCenter: nil
      )
    }
    if hasPrimary {
      return SwipeBackOrbLayout(
        pivot: pivot,
        snoozeCenter: nil,
        primaryCenter: point(
          angle: SwipeBackTriageMetrics.singleArcRad,
          radius: SwipeBackTriageMetrics.singleOrbRadius
        )
      )
    }
    return SwipeBackOrbLayout(pivot: pivot, snoozeCenter: nil, primaryCenter: nil)
  }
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

  // UIKit invokes shouldReceive(_ event:) on .possible recognizers attached to the window before
  // delivering touchesEnded to UINavigationController's edge/content pop gesture recognizers.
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
    // Never fail mid-swipe when another gesture (e.g. scroll view handoff) cancels view touches;
    // failing here would stop shouldReceive(_ event:) from observing the final finger liftoff.
    if owner?.isTrackingActivePop != true {
      state = .failed
    }
  }
}

@MainActor
private final class BottegaSwipeBackOrbView: UIView {
  private let shadowContainer = UIView()
  private let effectView: UIVisualEffectView
  private let solidFillView = UIView()
  private let iconView = UIImageView()
  private let actionLabel = UILabel()

  private var isDark = false
  private var tone: String = "settle" // "snooze" | "settle" | "unsettle" | "unsnooze"
  private var isArmed = false
  private var isDimmed = false
  private var isRTL = false
  private var expandedWidth: CGFloat = SwipeBackTriageMetrics.minExpandedWidth
  private var hasAppliedState = false
  private var lastEffectiveReveal: CGFloat = -1
  private var lastCenterPoint: CGPoint = .zero
  private var lastPivotPoint: CGPoint = .zero
  private var lastTargetExpandedWidth: CGFloat = 0

  init() {
    if #available(iOS 26.0, *) {
      let glass = UIGlassEffect(style: .regular)
      glass.isInteractive = false
      effectView = UIVisualEffectView(effect: glass)
    } else {
      effectView = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))
    }
    super.init(frame: CGRect(x: 0, y: 0, width: SwipeBackTriageMetrics.orbSize, height: SwipeBackTriageMetrics.orbSize))
    isUserInteractionEnabled = false

    shadowContainer.layer.shadowColor = UIColor.black.cgColor
    shadowContainer.layer.shadowOffset = CGSize(width: 0, height: 8)
    shadowContainer.layer.shadowRadius = 14
    shadowContainer.layer.shadowOpacity = 0.14
    addSubview(shadowContainer)

    effectView.layer.cornerRadius = SwipeBackTriageMetrics.orbSize / 2
    effectView.clipsToBounds = true
    shadowContainer.addSubview(effectView)

    solidFillView.alpha = 0
    effectView.contentView.addSubview(solidFillView)

    actionLabel.font = UIFont.systemFont(ofSize: 15, weight: .semibold)
    actionLabel.alpha = 0
    actionLabel.lineBreakMode = .byTruncatingTail
    actionLabel.adjustsFontSizeToFitWidth = true
    actionLabel.minimumScaleFactor = 0.85
    actionLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    effectView.contentView.addSubview(actionLabel)

    iconView.contentMode = .scaleAspectFit
    iconView.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 20, weight: .semibold)
    effectView.contentView.addSubview(iconView)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let w = bounds.width
    let h = bounds.height
    guard w > 0, h > 0 else { return }

    shadowContainer.frame = bounds
    effectView.frame = bounds
    effectView.layer.cornerRadius = h / 2
    solidFillView.frame = CGRect(origin: .zero, size: bounds.size)

    let halfOrb = SwipeBackTriageMetrics.orbSize / 2
    let iconCenterX = isRTL ? halfOrb : (w - halfOrb)
    iconView.bounds = CGRect(x: 0, y: 0, width: 24, height: 24)
    iconView.center = CGPoint(x: iconCenterX, y: h / 2)

    // Keep the label at its target slot width anchored next to the icon so spring expansion
    // reveals crisp text out of the rounded mask without mid-flight truncation jitter.
    let labelSlotWidth = max(
      1,
      expandedWidth - SwipeBackTriageMetrics.labelLeadingPad - SwipeBackTriageMetrics.labelTrailingInset
    )
    let labelX = isRTL
      ? SwipeBackTriageMetrics.labelTrailingInset
      : (w - SwipeBackTriageMetrics.labelTrailingInset - labelSlotWidth)
    actionLabel.frame = CGRect(x: labelX, y: 0, width: labelSlotWidth, height: h)
    actionLabel.textAlignment = isRTL ? .left : .right
  }

  func configure(label: String, symbolName: String, tone: String, isDark: Bool) {
    self.tone = tone
    self.isDark = isDark
    actionLabel.text = label
    iconView.image = UIImage(systemName: symbolName)
    overrideUserInterfaceStyle = isDark ? .dark : .light
    hasAppliedState = false
    applyColors()
    setNeedsLayout()
  }

  func computeExpandedWidth(maxBudget: CGFloat) -> CGFloat {
    let clampedMax = max(
      SwipeBackTriageMetrics.minExpandedWidth,
      min(SwipeBackTriageMetrics.maxExpandedWidth, maxBudget)
    )
    let naturalTextWidth = ceil(actionLabel.intrinsicContentSize.width)
    let overhead = SwipeBackTriageMetrics.labelLeadingPad + SwipeBackTriageMetrics.labelTrailingInset + 4
    let target = naturalTextWidth + overhead
    expandedWidth = min(clampedMax, max(SwipeBackTriageMetrics.minExpandedWidth, target))
    return expandedWidth
  }

  func applyVisualState(
    armed: Bool,
    dimmed: Bool,
    isRTL: Bool,
    centerPoint: CGPoint,
    pivotPoint: CGPoint,
    reveal: CGFloat,
    maxBudget: CGFloat
  ) {
    let targetExpandedW = computeExpandedWidth(maxBudget: maxBudget)
    let clampedReveal = max(0, min(1, reveal))
    let effectiveReveal = armed ? 1.0 : clampedReveal

    // Skip redundant frame/transform writes so an in-flight spring morph is never interrupted
    // by subsequent 120Hz touch-move events while the armed slot and reveal remain constant.
    if hasAppliedState
      && armed == isArmed
      && dimmed == isDimmed
      && isRTL == self.isRTL
      && abs(effectiveReveal - lastEffectiveReveal) < 0.001
      && abs(centerPoint.x - lastCenterPoint.x) < 0.25
      && abs(centerPoint.y - lastCenterPoint.y) < 0.25
      && abs(pivotPoint.x - lastPivotPoint.x) < 0.25
      && abs(pivotPoint.y - lastPivotPoint.y) < 0.25
      && abs(targetExpandedW - lastTargetExpandedWidth) < 0.25
    {
      return
    }

    hasAppliedState = true
    self.isArmed = armed
    self.isDimmed = dimmed
    self.isRTL = isRTL
    lastEffectiveReveal = effectiveReveal
    lastCenterPoint = centerPoint
    lastPivotPoint = pivotPoint
    lastTargetExpandedWidth = targetExpandedW

    let targetW = armed ? targetExpandedW : SwipeBackTriageMetrics.orbSize
    let targetH = armed ? SwipeBackTriageMetrics.orbArmedHeight : SwipeBackTriageMetrics.orbSize
    let halfOrb = SwipeBackTriageMetrics.orbSize / 2

    // Anchor by the trailing edge (right edge in LTR, left edge in RTL) so expanding into a
    // pill blooms leftward/inward while keeping the icon locked directly under the thumb.
    let frameX = isRTL
      ? (centerPoint.x - halfOrb)
      : (centerPoint.x + halfOrb - targetW)
    let frameY = centerPoint.y - targetH / 2

    // Set bounds + center so transforms (reveal fan-out and dimmed scale) compose cleanly.
    bounds = CGRect(x: 0, y: 0, width: targetW, height: targetH)
    center = CGPoint(x: frameX + targetW / 2, y: frameY + targetH / 2)
    layoutIfNeeded()

    applyColors()
    solidFillView.alpha = armed ? 1 : 0
    actionLabel.alpha = armed ? 1 : 0

    alpha = effectiveReveal * (dimmed ? 0.40 : 1.0)

    if UIAccessibility.isReduceMotionEnabled {
      transform = .identity
      iconView.transform = .identity
    } else {
      let progress = 1.0 - effectiveReveal
      let fanDx = -(centerPoint.x - pivotPoint.x) * 0.45 * progress
      let fanDy = -(centerPoint.y - pivotPoint.y) * 0.45 * progress
      let revealScale = 0.58 + 0.42 * effectiveReveal
      let dimScale: CGFloat = dimmed ? 0.84 : 1.0
      let totalScale = revealScale * dimScale
      transform = CGAffineTransform(translationX: fanDx, y: fanDy).scaledBy(x: totalScale, y: totalScale)

      if armed {
        iconView.transform =
          tone == "snooze"
          ? CGAffineTransform(scaleX: 1.06, y: 1.06).rotated(by: -0.14)
          : CGAffineTransform(scaleX: 1.06, y: 1.06)
      } else {
        iconView.transform = .identity
      }
    }
  }

  private func applyColors() {
    let accentBg = isDark
      ? UIColor(red: 0.98, green: 0.98, blue: 0.98, alpha: 1) // #fafafa
      : UIColor(red: 0.078, green: 0.078, blue: 0.086, alpha: 1) // #141416
    let accentFg = isDark
      ? UIColor(red: 0.067, green: 0.067, blue: 0.067, alpha: 1) // #111111
      : UIColor(red: 0.98, green: 0.98, blue: 0.98, alpha: 1) // #fafafa

    let onDarkSurface = isArmed ? !isDark : isDark
    let sky = onDarkSurface
      ? UIColor(red: 0.22, green: 0.741, blue: 0.973, alpha: 1) // #38bdf8
      : UIColor(red: 0.008, green: 0.518, blue: 0.78, alpha: 1) // #0284c7
    let success = onDarkSurface
      ? UIColor(red: 0, green: 0.831, blue: 0.573, alpha: 1) // #00d492
      : UIColor(red: 0, green: 0.478, blue: 0.333, alpha: 1) // #007a55
    let neutralTint = onDarkSurface
      ? UIColor(red: 0.894, green: 0.894, blue: 0.906, alpha: 1) // #e4e4e7
      : UIColor(red: 0.247, green: 0.247, blue: 0.275, alpha: 1) // #3f3f46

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
    actionLabel.textColor = accentFg
    iconView.tintColor = semanticTint

    let scale = traitCollection.displayScale > 0 ? traitCollection.displayScale : 2.0
    effectView.layer.borderWidth = isArmed ? 0 : (1.0 / scale)
    effectView.layer.borderColor = (isDark ? UIColor.white : UIColor.black)
      .withAlphaComponent(isDark ? 0.16 : 0.09)
      .cgColor
    shadowContainer.layer.shadowOffset = isArmed ? CGSize(width: 0, height: 12) : CGSize(width: 0, height: 8)
    shadowContainer.layer.shadowRadius = isArmed ? 18 : 14
    shadowContainer.layer.shadowOpacity = isArmed ? (isDark ? 0.44 : 0.28) : (isDark ? 0.34 : 0.14)
  }
}

@MainActor
private final class BottegaSwipeBackTriageOverlayView: UIView {
  private let snoozeOrb = BottegaSwipeBackOrbView()
  private let primaryOrb = BottegaSwipeBackOrbView()

  private var snoozeEnabled = false
  private var primaryEnabled = false
  private var lastReveal: CGFloat = 0
  private var lastArmed: SwipeBackTriageSlot?
  private var lastIsRTL = false

  init() {
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    translatesAutoresizingMaskIntoConstraints = false
    alpha = 0

    addSubview(snoozeOrb)
    addSubview(primaryOrb)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.width > 0 && bounds.height > 0 && alpha > 0.01 {
      applyOrbLayout(reveal: lastReveal, armed: lastArmed, isRTL: lastIsRTL)
    }
  }

  func configure(
    snoozeEnabled: Bool,
    snoozeLabel: String,
    primaryEnabled: Bool,
    primaryLabel: String,
    primarySymbol: String,
    primaryTone: String,
    isDark: Bool
  ) {
    self.snoozeEnabled = snoozeEnabled
    self.primaryEnabled = primaryEnabled
    snoozeOrb.isHidden = !snoozeEnabled
    primaryOrb.isHidden = !primaryEnabled

    if snoozeEnabled {
      snoozeOrb.configure(
        label: snoozeLabel,
        symbolName: "clock",
        tone: "snooze",
        isDark: isDark
      )
    }
    if primaryEnabled {
      primaryOrb.configure(
        label: primaryLabel,
        symbolName: primarySymbol,
        tone: primaryTone,
        isDark: isDark
      )
    }
  }

  private func applyOrbLayout(reveal: CGFloat, armed: SwipeBackTriageSlot?, isRTL: Bool) {
    guard bounds.width > 0, bounds.height > 0 else { return }
    let layout = SwipeBackOrbLayout.compute(
      width: bounds.width,
      height: bounds.height,
      safeBottom: safeAreaInsets.bottom,
      isRTL: isRTL,
      hasSnooze: snoozeEnabled,
      hasPrimary: primaryEnabled
    )
    let halfOrb = SwipeBackTriageMetrics.orbSize / 2

    if let snoozeCenter = layout.snoozeCenter {
      let maxBudget = isRTL
        ? (bounds.width - (snoozeCenter.x - halfOrb) - SwipeBackTriageMetrics.leadingEdgeMargin)
        : ((snoozeCenter.x + halfOrb) - SwipeBackTriageMetrics.leadingEdgeMargin)
      snoozeOrb.applyVisualState(
        armed: armed == .snooze,
        dimmed: armed == .primary,
        isRTL: isRTL,
        centerPoint: snoozeCenter,
        pivotPoint: layout.pivot,
        reveal: reveal,
        maxBudget: maxBudget
      )
    }
    if let primaryCenter = layout.primaryCenter {
      let maxBudget = isRTL
        ? (bounds.width - (primaryCenter.x - halfOrb) - SwipeBackTriageMetrics.leadingEdgeMargin)
        : ((primaryCenter.x + halfOrb) - SwipeBackTriageMetrics.leadingEdgeMargin)
      primaryOrb.applyVisualState(
        armed: armed == .primary,
        dimmed: armed == .snooze,
        isRTL: isRTL,
        centerPoint: primaryCenter,
        pivotPoint: layout.pivot,
        reveal: reveal,
        maxBudget: maxBudget
      )
    }

    // Keep the armed pill visually above its dimmed sibling if their edges ever approach on narrow phones.
    if armed == .snooze {
      bringSubviewToFront(snoozeOrb)
    } else if armed == .primary {
      bringSubviewToFront(primaryOrb)
    }
  }

  func update(reveal: CGFloat, armed: SwipeBackTriageSlot?, isRTL: Bool, animatedStateChange: Bool) {
    let clamped = max(0, min(1, reveal))
    lastReveal = clamped
    lastArmed = armed
    lastIsRTL = isRTL
    alpha = clamped > 0.001 ? 1 : 0

    let apply = {
      self.applyOrbLayout(reveal: clamped, armed: armed, isRTL: isRTL)
    }

    if animatedStateChange && !UIAccessibility.isReduceMotionEnabled {
      UIView.animate(
        withDuration: 0.28,
        delay: 0,
        usingSpringWithDamping: 0.78,
        initialSpringVelocity: 0.35,
        options: [.beginFromCurrentState, .allowUserInteraction],
        animations: apply
      )
    } else {
      apply()
    }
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
        self.snoozeOrb.transform = self.snoozeOrb.transform.scaledBy(x: 0.82, y: 0.82)
        self.primaryOrb.transform = self.primaryOrb.transform.scaledBy(x: 0.82, y: 0.82)
      },
      completion: { _ in
        completion()
      }
    )
  }
}

/// Observes the owning UINavigationController's interactive pop gesture (edge and iOS 26 full-screen
/// content pop) to present bottom-trailing radial Snooze / Settle orbs with Style C leftward morph.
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
  var primaryEnabled = false {
    didSet {
      syncAttachment()
      syncOverlayConfig()
    }
  }
  var primaryLabel = "Settle" { didSet { syncOverlayConfig() } }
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

  fileprivate var isTrackingActivePop: Bool {
    isTrackingPop
  }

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

  private func ensureReleaseGateAttached(in nav: UINavigationController) {
    // Attach to the window (falling back to nav.view before window mount) so left-bezel edge
    // swipes and full-screen content pops both hit our gate before touchesEnded reaches UIKit.
    let targetView: UIView? = nav.view.window ?? window ?? nav.view
    guard let targetView else { return }
    if let existing = releaseGate {
      if existing.view === targetView { return }
      existing.view?.removeGestureRecognizer(existing)
      targetView.addGestureRecognizer(existing)
      return
    }
    let gate = BottegaSwipeBackReleaseGate(owner: self)
    targetView.addGestureRecognizer(gate)
    releaseGate = gate
  }

  private func resetReleaseGate() {
    guard let gate = releaseGate else { return }
    gate.isEnabled = false
    gate.isEnabled = true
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
      ensureReleaseGateAttached(in: nav)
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

    ensureReleaseGateAttached(in: nav)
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
      primaryEnabled: primaryEnabled,
      primaryLabel: primaryLabel,
      primarySymbol: primarySymbol,
      primaryTone: primaryTone,
      isDark: appearance == "dark"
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
      ensureReleaseGateAttached(in: nav)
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
      overlay.update(reveal: 0, armed: nil, isRTL: isRTL, animatedStateChange: false)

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
      overlay.update(reveal: reveal, armed: nextArmed, isRTL: isRTL, animatedStateChange: nextArmed != previousArmed)

    case .ended, .cancelled, .failed:
      guard isTrackingPop, activePopGesture === gesture else { return }
      let committedSlot = armedSlot
      let wasInterceptedSnooze = interceptedSnoozeRelease
      let wasEnded = gesture.state == .ended
      isTrackingPop = false
      activePopGesture = nil
      armedSlot = nil
      interceptedSnoozeRelease = false
      resetReleaseGate()

      if let overlay = overlayView {
        overlay.dismiss(animated: true) { [weak self, weak overlay] in
          if self?.overlayView === overlay {
            self?.removeOverlayImmediately()
          }
        }
      }

      if wasInterceptedSnooze {
        selectionFeedback.selectionChanged()
        // Report UIKit's real transition outcome instead of assuming cancellation succeeded.
        dispatchCommit(slot: .snooze, in: nav)
        return
      }

      if wasEnded, let committedSlot {
        if committedSlot == .snooze {
          // Fallback if release gate did not fire before .ended: report actual pop outcome so
          // JS either presents on Thread or hands off cleanly to Home without flashing/vanishing.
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
          // Emit before Thread unmounts so JS can hand off Snooze to Home or run Settle cleanly.
          self?.onCommit(["action": slot.rawValue, "popped": true])
        } else {
          // Wait until UIKit finishes cancelling the interactive pop before JS opens a sheet or pops.
          coordinator.animate(alongsideTransition: nil) { [weak self] context in
            self?.onCommit(["action": slot.rawValue, "popped": !context.isCancelled])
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
    guard snoozeEnabled || primaryEnabled, width > 0, height > 0 else {
      return (0, nil)
    }

    let clampedT = max(
      0,
      min(
        1,
        (max(0, dx) - SwipeBackTriageMetrics.revealStart)
          / (SwipeBackTriageMetrics.revealEnd - SwipeBackTriageMetrics.revealStart)
      )
    )
    let reveal = clampedT * clampedT * (3 - 2 * clampedT)
    guard reveal >= SwipeBackTriageMetrics.armMinReveal else {
      return (reveal, nil)
    }

    let layout = SwipeBackOrbLayout.compute(
      width: width,
      height: height,
      safeBottom: safeBottom,
      isRTL: isRTL,
      hasSnooze: snoozeEnabled,
      hasPrimary: primaryEnabled
    )
    let dSnooze = layout.snoozeCenter.map { hypot(x - $0.x, y - $0.y) } ?? .infinity
    let dPrimary = layout.primaryCenter.map { hypot(x - $0.x, y - $0.y) } ?? .infinity

    if previousArmed == nil {
      if abs(y - startY) < SwipeBackTriageMetrics.verticalIntentThreshold {
        return (reveal, nil)
      }
      if dSnooze <= SwipeBackTriageMetrics.orbHitRadius && dSnooze <= dPrimary {
        return (reveal, .snooze)
      }
      if dPrimary <= SwipeBackTriageMetrics.orbHitRadius {
        return (reveal, .primary)
      }
      return (reveal, nil)
    }

    if previousArmed == .snooze {
      if dPrimary <= SwipeBackTriageMetrics.orbSwitchRadius {
        return (reveal, .primary)
      }
      if dSnooze > SwipeBackTriageMetrics.orbKeepRadius {
        return (reveal, nil)
      }
      return (reveal, .snooze)
    }

    if dSnooze <= SwipeBackTriageMetrics.orbSwitchRadius {
      return (reveal, .snooze)
    }
    if dPrimary > SwipeBackTriageMetrics.orbKeepRadius {
      return (reveal, nil)
    }
    return (reveal, .primary)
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
