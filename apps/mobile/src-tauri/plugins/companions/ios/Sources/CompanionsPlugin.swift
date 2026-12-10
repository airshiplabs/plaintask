import Tauri
import UIKit
import WatchConnectivity
import WebKit
import WidgetKit

class CompanionsPlugin: Plugin, WCSessionDelegate {
  private weak var webview: WKWebView?
  private let readTheFilesAgain = "window.dispatchEvent(new Event('focus'))"

  @objc public override func load(webview: WKWebView) {
    self.webview = webview
    NotificationCenter.default.addObserver(self, selector: #selector(tasksMayHaveChanged), name: UIApplication.didEnterBackgroundNotification, object: nil)
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  @objc private func tasksMayHaveChanged() {
    WidgetCenter.shared.reloadAllTimelines()
    tellTheWatch()
  }

  private func viewsNow() throws -> [String: Any] {
    let rules = try TaskRules.onThisDevice()
    var views: [String: Any] = [:]
    for view in WatchWire.views { views[view] = WatchWire.wire(try rules.view(view)) }
    return views
  }

  private func tellTheWatch() {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated, let views = try? viewsNow() else { return }
    try? WCSession.default.updateApplicationContext(views)
  }

  private func answer(_ message: [String: Any]) throws -> [String: Any] {
    let rules = try TaskRules.onThisDevice()
    var said: String?
    if let title = message[WatchWire.capture] as? String {
      said = try rules.capture(title)
    } else if let done = message[WatchWire.done] as? [String: Any], let view = done[WatchWire.view] as? String, let row = WatchWire.rows([done]).first {
      said = try rules.done(row, in: view)
    }
    var reply = try viewsNow()
    if let said {
      reply[WatchWire.said] = said
      DispatchQueue.main.async { [weak self] in
        self?.webview?.evaluateJavaScript(self?.readTheFilesAgain ?? "")
        WidgetCenter.shared.reloadAllTimelines()
      }
    }
    return reply
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
    do { replyHandler(try answer(message)) } catch { replyHandler([WatchWire.refused: error.localizedDescription]) }
  }

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    tellTheWatch()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }
}

@_cdecl("init_plugin_companions")
public func initPlugin() -> Plugin {
  return CompanionsPlugin()
}
