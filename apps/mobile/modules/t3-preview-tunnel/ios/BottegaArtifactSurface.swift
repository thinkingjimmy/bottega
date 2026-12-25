// [INPUT]: A retained editor's route, React selection and one display refresh.
// [OUTPUT]: A read-only first frame when React misses the refresh, followed by normal interaction.
// [POS]: Keeps the iOS editor visible during a slow reopen without forwarding taps to the workspace.
// [PROTOCOL]: Update this header when making changes.

struct BottegaArtifactPresentation {
  enum Phase { case parked, pending, preview, active }

  private var routeKey = ""
  private(set) var phase = Phase.parked

  mutating func commit(routeKey: String, active: Bool) {
    if active {
      phase = .active
    } else if phase == .active || self.routeKey != routeKey {
      phase = .parked
    }
    self.routeKey = routeKey
  }

  mutating func request(routeKey: String) -> Bool {
    guard phase == .parked, !routeKey.isEmpty, routeKey == self.routeKey else { return false }
    phase = .pending
    return true
  }

  mutating func displayFrame(eligible: Bool) {
    guard phase == .pending else { return }
    phase = eligible ? .preview : .parked
  }
}

#if canImport(UIKit)
import ExpoModulesCore
import UIKit

@MainActor
final class BottegaArtifactSurface: ExpoView {
  var routeKey = ""
  var active = false
  private var presentation = BottegaArtifactPresentation()
  private var link: CADisplayLink?
  private var stillEligible: (() -> Bool)?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isHidden = true
  }

  func commitVisibility() {
    presentation.commit(routeKey: routeKey, active: active)
    if presentation.phase != .pending { cancelFrame() }
    isHidden = presentation.phase != .active && presentation.phase != .preview
    accessibilityElementsHidden = !active
    accessibilityViewIsModal = active
  }

  func requestReveal(routeKey: String, eligible: @escaping () -> Bool) {
    guard window != nil, presentation.request(routeKey: routeKey) else { return }
    stillEligible = eligible
    let link = CADisplayLink(target: self, selector: #selector(displayFrame))
    self.link = link
    link.add(to: .main, forMode: .common)
  }

  @objc private func displayFrame() {
    let eligible = window != nil && stillEligible?() == true
    cancelFrame()
    presentation.displayFrame(eligible: eligible)
    if presentation.phase == .preview { isHidden = false }
  }

  private func cancelFrame() {
    link?.invalidate()
    link = nil
    stillEligible = nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      cancelFrame()
      presentation.displayFrame(eligible: false)
    }
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    switch presentation.phase {
    case .active: return super.hitTest(point, with: event)
    case .preview: return self.point(inside: point, with: event) ? self : nil
    case .parked, .pending: return nil
    }
  }
}
#endif
