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
    currentPlugin = self
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(background), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(foreground), name: UIApplication.didBecomeActiveNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(tasksMayHaveChanged), name: UIApplication.didEnterBackgroundNotification, object: nil)
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  fileprivate var ticket: UInt64 = 0
  private var task = UIBackgroundTaskIdentifier.invalid
  private let cover = UIView()

  @objc private func background() {
    if let webview {
      cover.backgroundColor = .systemBackground
      cover.frame = webview.bounds
      cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      webview.addSubview(cover)
    }
    ticket += 1
    beginFlush()
    webview?.evaluateJavaScript("window.dispatchEvent(new Event('plaintask:background'))")
  }

  @objc private func foreground() {
    cover.removeFromSuperview()
    ticket += 1
    endFlush()
    resumeWrites()
    webview?.evaluateJavaScript(readTheFilesAgain)
  }

  fileprivate func beginFlush() {
    guard task == .invalid else { return }
    task = UIApplication.shared.beginBackgroundTask(withName: "Save tasks") { [weak self] in
      expireLock()
      self?.endFlush()
    }
    if task == .invalid { expireLock() }
  }

  fileprivate func endFlush() {
    guard task != .invalid else { return }
    if UIApplication.shared.applicationState != .active { expireLock() }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }

  @objc fileprivate func tasksMayHaveChanged() {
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

private weak var currentPlugin: CompanionsPlugin?

@_silgen_name("plaintask_expire_lock") private func expireLock()
@_silgen_name("plaintask_foreground") private func resumeWrites()

@_cdecl("plaintask_begin_flush")
public func beginBackgroundFlush() -> UInt64 {
  func begin() -> UInt64 {
    guard let plugin = currentPlugin else { return 0 }
    plugin.ticket += 1
    if UIApplication.shared.applicationState != .active { plugin.beginFlush() }
    return plugin.ticket
  }
  return Thread.isMainThread ? begin() : DispatchQueue.main.sync(execute: begin)
}

@_cdecl("plaintask_end_flush")
public func endBackgroundFlush(_ ticket: UInt64) {
  DispatchQueue.main.async {
    guard let plugin = currentPlugin, plugin.ticket == ticket else { return }
    plugin.endFlush()
  }
}

@_cdecl("plaintask_reload")
public func reloadCompanions() {
  DispatchQueue.main.async { currentPlugin?.tasksMayHaveChanged() }
}

@_cdecl("plaintask_is_ipad")
public func isIPad() -> Bool { UIDevice.current.userInterfaceIdiom == .pad }

@_cdecl("plaintask_exclude_backup")
public func excludeFromBackup(_ path: UnsafePointer<CChar>) -> Bool {
  var url = URL(fileURLWithPath: String(cString: path), isDirectory: true)
  var values = URLResourceValues()
  values.isExcludedFromBackup = true
  do {
    try url.setResourceValues(values)
    return true
  } catch { return false }
}
