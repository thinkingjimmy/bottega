// [INPUT]: Native UIKit view controller hierarchy with an attached UISearchController.
// [OUTPUT]: Forwards UISearchControllerDelegate.didDismissSearchController events to JS on visible screens.
// [POS]: Recovers iOS 27 integrated search close-button dismissals that skip UISearchBarDelegate callbacks.
// [PROTOCOL]: Update this header when making changes.

import ExpoModulesCore
import UIKit

@MainActor
private final class BottegaSearchControllerDelegateProxy: NSObject, UISearchControllerDelegate {
  private weak var owner: T3SearchDismissObserverView?
  weak var previousDelegate: (any UISearchControllerDelegate)?

  init(owner: T3SearchDismissObserverView, previousDelegate: (any UISearchControllerDelegate)?) {
    self.owner = owner
    self.previousDelegate = previousDelegate
  }

  func willPresentSearchController(_ searchController: UISearchController) {
    previousDelegate?.willPresentSearchController?(searchController)
  }

  func didPresentSearchController(_ searchController: UISearchController) {
    previousDelegate?.didPresentSearchController?(searchController)
  }

  func willDismissSearchController(_ searchController: UISearchController) {
    previousDelegate?.willDismissSearchController?(searchController)
  }

  func didDismissSearchController(_ searchController: UISearchController) {
    previousDelegate?.didDismissSearchController?(searchController)
    owner?.handleDidDismiss(searchController)
  }
}

/// Observes the owning screen's `UISearchController` dismissal on visible screens so iOS 27's
/// integrated close button (which skips `searchBarCancelButtonClicked:` and `textDidChange:`)
/// still reports its cleared state back to JS.
final class T3SearchDismissObserverView: ExpoView {
  let onSearchDismiss = EventDispatcher()

  private weak var hostViewController: UIViewController?
  private weak var observedSearchController: UISearchController?
  private var delegateProxy: BottegaSearchControllerDelegateProxy?
  private var searchControllerObservation: NSKeyValueObservation?

  var syncKey = "" {
    didSet {
      if syncKey != oldValue {
        syncSearchController()
      }
    }
  }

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
      syncSearchController()
      // Header options can attach the UISearchController after the screen view first enters the window.
      DispatchQueue.main.async { [weak self] in
        self?.syncSearchController()
      }
    }
  }

  override func didMoveToSuperview() {
    super.didMoveToSuperview()
    if window != nil {
      syncSearchController()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if window != nil {
      syncSearchController()
    }
  }

  fileprivate func handleDidDismiss(_ searchController: UISearchController) {
    guard !searchController.isActive else { return }
    guard let hostViewController,
      Self.isHostScreenVisible(hostViewController, for: searchController)
    else {
      return
    }
    onSearchDismiss(["text": searchController.searchBar.text ?? ""])
  }

  private func syncSearchController() {
    guard window != nil, let viewController = findHostViewController() else {
      detach()
      return
    }
    if hostViewController !== viewController {
      detach()
      hostViewController = viewController
      searchControllerObservation = viewController.navigationItem.observe(
        \.searchController,
        options: [.new]
      ) { [weak self] _, _ in
        DispatchQueue.main.async {
          self?.syncSearchController()
        }
      }
    }
    attachSearchController(viewController.navigationItem.searchController)
  }

  private func attachSearchController(_ searchController: UISearchController?) {
    if let searchController,
      observedSearchController === searchController,
      let proxy = delegateProxy,
      searchController.delegate === proxy {
      return
    }
    detachSearchController()
    guard let searchController else { return }
    let existing = searchController.delegate
    if existing?.responds(to: #selector(UISearchControllerDelegate.presentSearchController(_:))) == true {
      return
    }
    let proxy = BottegaSearchControllerDelegateProxy(owner: self, previousDelegate: existing)
    searchController.delegate = proxy
    observedSearchController = searchController
    delegateProxy = proxy
  }

  private func detachSearchController() {
    if let searchController = observedSearchController,
      let proxy = delegateProxy,
      searchController.delegate === proxy {
      searchController.delegate = proxy.previousDelegate
    }
    observedSearchController = nil
    delegateProxy = nil
  }

  private func detach() {
    searchControllerObservation?.invalidate()
    searchControllerObservation = nil
    detachSearchController()
    hostViewController = nil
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

  private static func isHostScreenVisible(
    _ viewController: UIViewController,
    for searchController: UISearchController
  ) -> Bool {
    guard viewController.viewIfLoaded?.window != nil else { return false }
    guard viewController.navigationItem.searchController === searchController else { return false }
    guard viewController.transitionCoordinator == nil else { return false }

    var current: UIViewController? = viewController
    while let candidate = current {
      guard !candidate.isBeingDismissed, !candidate.isMovingFromParent else { return false }
      if let presented = candidate.presentedViewController,
        presented !== searchController,
        !isSelfOrAncestor(presented, of: viewController) {
        return false
      }
      if let navigationController = candidate as? UINavigationController,
        let topViewController = navigationController.topViewController,
        !isSelfOrAncestor(topViewController, of: viewController) {
        return false
      }
      if let tabBarController = candidate as? UITabBarController,
        let selectedViewController = tabBarController.selectedViewController,
        !isSelfOrAncestor(selectedViewController, of: viewController) {
        return false
      }
      if let splitViewController = candidate as? UISplitViewController,
        !splitViewController.isCollapsed,
        splitViewController.displayMode == .secondaryOnly,
        let primaryViewController = splitViewController.viewController(for: .primary),
        isSelfOrAncestor(primaryViewController, of: viewController) {
        return false
      }
      current = candidate.parent
    }
    return true
  }

  private static func isSelfOrAncestor(
    _ ancestor: UIViewController,
    of viewController: UIViewController
  ) -> Bool {
    var current: UIViewController? = viewController
    while let candidate = current {
      if candidate === ancestor { return true }
      current = candidate.parent
    }
    return false
  }
}
