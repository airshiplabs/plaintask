import Tauri
import UIKit
import WebKit

class ScreenPlugin: Plugin, WKScriptMessageHandler {
  private weak var webview: WKWebView?
  private var windowFollowsTurns = false
  private var keyboardOnScreen: CGRect?
  private var told: CGFloat?
  private let settleSeconds = 0.1
  private let barShowsSeconds = 0.5

  @objc public override func load(webview: WKWebView) {
    self.webview = webview
    webview.configuration.userContentController.add(self, name: "screen")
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
    guard let onScreen = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
    keyboardOnScreen = onScreen
    tellThePage(evenIfUnchanged: true)
    let animation = notification.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0
    tellThePageOnceSettled(after: animation + settleSeconds)
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    tellThePageOnceSettled(after: barShowsSeconds)
  }

  private func tellThePageOnceSettled(after seconds: Double) {
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in self?.tellThePage(evenIfUnchanged: false) }
  }

  private func tellThePage(evenIfUnchanged: Bool) {
    guard let webview = webview, let window = webview.window else { return }
    let page = webview.bounds
    let spansThePage = { (box: CGRect) in box.minX <= page.minX && box.maxX >= page.maxX && box.minY < page.maxY ? box : nil }
    let keyboard = keyboardOnScreen.flatMap { spansThePage(webview.convert($0, from: window.screen.coordinateSpace)) }
    let field = webview.scrollView.subviews.first { $0.isFirstResponder }
    let bar = field?.inputAccessoryView.flatMap { $0.window == nil ? nil : spansThePage(webview.convert($0.bounds, from: $0)) }
    let covered = (keyboard ?? bar).map { page.maxY - max($0.minY, page.minY) } ?? 0
    guard evenIfUnchanged || covered != told else { return }
    told = covered
    webview.evaluateJavaScript("dispatchEvent(new CustomEvent('plaintask:keyboard', { detail: \(covered) }))")
  }
}

@_cdecl("init_plugin_screen")
public func initPlugin() -> Plugin {
  return ScreenPlugin()
}
