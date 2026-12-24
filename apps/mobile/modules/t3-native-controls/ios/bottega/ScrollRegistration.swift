// [INPUT]: The scroll view attached to an iOS workspace column.
// [OUTPUT]: Restores a missing or stale scroll registration on the owning screen.
// [POS]: Keeps recycled scroll views from coupling the layout of two columns.
// [PROTOCOL]: Update this header when making changes.

import UIKit

extension T3ScrollEdgeBleedView {
  // The Screens marker registers once in willMoveToWindow. Retry after attachment
  // only if its owner missed that registration or still points into another column.
  func repairScrollRegistration(_ scrollView: UIScrollView) {
    let register = NSSelectorFromString("registerDescendantScrollView:")
    let cached = NSSelectorFromString("cachedContentScrollView")
    var ancestor = superview
    while let view = ancestor {
      if view.responds(to: register) {
        guard view.responds(to: cached) else { return }
        let current = view.perform(cached)?.takeUnretainedValue() as? UIScrollView
        if current?.isDescendant(of: view) != true {
          view.perform(register, with: scrollView)
        }
        return
      }
      ancestor = view.superview
    }
  }
}
