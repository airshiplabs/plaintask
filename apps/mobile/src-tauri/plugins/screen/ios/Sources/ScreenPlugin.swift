import Tauri
import UIKit
import WebKit

class ScreenPlugin: Plugin {
  private weak var webview: WKWebView?
  private var windowFollowsTurns = false

  @objc public override func load(webview: WKWebView) {
    self.webview = webview
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(sceneDidActivate), name: UIScene.didActivateNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardChangesFrame), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardChangesFrame), name: UIResponder.keyboardDidChangeFrameNotification, object: nil)
  }

  // UIKit works out a window's safe area for the window's own interface orientation. The window tao makes has
  // none (`windowInterfaceOrientation = unknown`), so UIKit and the web view keep the upright insets after a turn.
  // UIKit gives a window its orientation when its root view controller is set while its scene is active.
  @objc private func sceneDidActivate() {
    guard !windowFollowsTurns, let window = webview?.window, let controller = window.rootViewController else { return }
    windowFollowsTurns = true
    window.rootViewController = nil
    window.rootViewController = controller
  }

  @objc private func keyboardChangesFrame(_ notification: Notification) {
    guard let webview = webview, let window = webview.window,
      let onScreen = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
    else { return }
    let page = webview.bounds
    let keyboard = webview.convert(onScreen, from: window.screen.coordinateSpace)
    let field = webview.scrollView.subviews.first { $0.isFirstResponder }
    let bar = field?.inputAccessoryView.flatMap { $0.window == nil ? nil : webview.convert($0.bounds, from: $0) }
    let tops = [keyboard, bar].compactMap { $0 }
      .filter { $0.minX <= page.minX && $0.maxX >= page.maxX && $0.minY < page.maxY }
      .map { max($0.minY, page.minY) }
    let covered = tops.min().map { page.maxY - $0 } ?? 0
    webview.evaluateJavaScript("dispatchEvent(new CustomEvent('plaintask:keyboard', { detail: \(covered) }))")
  }
}

@_cdecl("init_plugin_screen")
public func initPlugin() -> Plugin {
  return ScreenPlugin()
}
