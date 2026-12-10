import Foundation
import WatchConnectivity
import WidgetKit

final class PhoneLink: NSObject, ObservableObject, WCSessionDelegate {
  static let outOfReach = "Your iPhone is out of reach."

  @Published private(set) var views: [String: [TaskRow]] = [:]
  @Published private(set) var said: String?
  @Published private(set) var refusal: String?

  private let session: WCSession
  private let kept: UserDefaults

  init(session: WCSession = .default, kept: UserDefaults = WatchStore.shared) {
    self.session = session
    self.kept = kept
    super.init()
    views = WatchStore.views(in: kept)
    session.delegate = self
    session.activate()
  }

  func ask() { send([WatchWire.ask: true]) }

  func capture(_ title: String) { send([WatchWire.capture: title]) }

  func done(_ row: TaskRow, in view: String) {
    send([WatchWire.done: [WatchWire.view: view, WatchWire.title: row.title, WatchWire.occurrence: row.occurrence] as [String: Any]])
  }

  private func send(_ message: [String: Any]) {
    guard session.activationState == .activated, session.isReachable else {
      show(refusal: PhoneLink.outOfReach)
      return
    }
    session.sendMessage(message, replyHandler: { [weak self] reply in self?.take(reply) }, errorHandler: { [weak self] error in self?.show(refusal: error.localizedDescription) })
  }

  private func show(refusal: String) {
    DispatchQueue.main.async {
      self.said = nil
      self.refusal = refusal
    }
  }

  private func take(_ reply: [String: Any]) {
    DispatchQueue.main.async {
      if let refused = reply[WatchWire.refused] as? String {
        self.said = nil
        self.refusal = refused
        return
      }
      var views: [String: [TaskRow]] = [:]
      for view in WatchWire.views { views[view] = WatchWire.rows(reply[view]) }
      self.views = views
      self.said = reply[WatchWire.said] as? String
      self.refusal = nil
      WatchStore.keep(views, in: self.kept)
      WidgetCenter.shared.reloadAllTimelines()
    }
  }

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    if !session.receivedApplicationContext.isEmpty { take(session.receivedApplicationContext) }
    if session.isReachable { ask() }
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    take(applicationContext)
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    if session.isReachable { ask() }
  }
}
