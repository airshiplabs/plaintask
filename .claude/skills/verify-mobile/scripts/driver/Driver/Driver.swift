import XCTest

struct Refusal: Error {
  let message: String
}

final class Driver: XCTestCase {
  private static let typeNames = [
    "any", "other", "application", "group", "window", "sheet", "drawer", "alert", "dialog", "button",
    "radioButton", "radioGroup", "checkBox", "disclosureTriangle", "popUpButton", "comboBox", "menuButton", "toolbarButton", "popover", "keyboard",
    "key", "navigationBar", "tabBar", "tabGroup", "toolbar", "statusBar", "table", "tableRow", "tableColumn", "outline",
    "outlineRow", "browser", "collectionView", "slider", "pageIndicator", "progressIndicator", "activityIndicator", "segmentedControl", "picker", "pickerWheel",
    "switch", "toggle", "link", "image", "icon", "searchField", "scrollView", "scrollBar", "staticText", "textField",
    "secureTextField", "datePicker", "textView", "menu", "menuItem", "menuBar", "menuBarItem", "map", "webView", "incrementArrow",
    "decrementArrow", "timeline", "ratingIndicator", "valueIndicator", "splitGroup", "splitter", "relevanceIndicator", "colorWell", "helpTag", "matte",
    "dockItem", "ruler", "rulerMarker", "grid", "levelIndicator", "cell", "layoutArea", "layoutItem", "handle", "stepper",
    "tab", "touchBar", "statusItem",
  ]
  private static let typedKeys = ["Enter": "\n", "Escape": "\u{1B}", "Space": " ", "Tab": "\t", "Backspace": "\u{8}"]
  private static let arrowKeys: [String: XCUIKeyboardKey] = ["ArrowUp": .upArrow, "ArrowDown": .downArrow, "ArrowLeft": .leftArrow, "ArrowRight": .rightArrow]
  private static let modifiers: [String: XCUIElement.KeyModifierFlags] = ["meta": .command, "ctrl": .control, "alt": .option, "shift": .shift]
  private static let orientations: [String: UIDeviceOrientation] = [
    "portrait": .portrait, "landscapeLeft": .landscapeLeft, "landscapeRight": .landscapeRight, "portraitUpsideDown": .portraitUpsideDown,
  ]
  private static let idleLimit: TimeInterval = 1200
  private static let frameSettleWait: TimeInterval = 3
  private static let quickTapGoneWait: TimeInterval = 2

  private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private var bundle = ""
  private lazy var app = XCUIApplication(bundleIdentifier: bundle)
  private var issues: [String] = []

  override func record(_ issue: XCTIssue) {
    issues.append(issue.compactDescription)
  }

  func testSession() throws {
    let known: [(XCUIElement.ElementType, String)] = [(.button, "button"), (.switch, "switch"), (.staticText, "staticText"), (.cell, "cell"), (.statusItem, "statusItem")]
    for (type, name) in known {
      try XCTSkipUnless(Driver.typeNames[safe: Int(type.rawValue)] == name, "this Xcode numbers its element types differently: \(name) is \(type.rawValue)")
    }
    let session = URL(fileURLWithPath: try XCTUnwrap(ProcessInfo.processInfo.environment["VERIFY_SESSION"], "VERIFY_SESSION is not set"))
    let config = try object(session.appendingPathComponent("session.json"))
    bundle = try XCTUnwrap(config["bundle"] as? String, "session.json has no bundle")
    let steps = session.appendingPathComponent("steps")
    var number = 1
    var lastStep = Date()
    while Date().timeIntervalSince(lastStep) < Driver.idleLimit {
      let file = steps.appendingPathComponent("\(number).json")
      guard FileManager.default.fileExists(atPath: file.path) else {
        Thread.sleep(forTimeInterval: 0.05)
        continue
      }
      let step = try object(file)
      issues = []
      var answer: [String: Any]
      do {
        if FileManager.default.fileExists(atPath: steps.appendingPathComponent("\(number).abandoned").path) {
          throw Refusal(message: "the helper stopped waiting for this step, so the driver did not run it")
        }
        answer = try run(step)
        if !issues.isEmpty { answer = ["failed": issues.map { String($0.split(separator: "\n").first ?? "").prefix(300) }.joined(separator: "\n")] }
      } catch let refusal as Refusal {
        answer = ["refused": refusal.message]
      } catch {
        answer = ["failed": "\(error)"]
      }
      try JSONSerialization.data(withJSONObject: answer, options: [.sortedKeys])
        .write(to: steps.appendingPathComponent("\(number).out.json"), options: .atomic)
      if step["do"] as? String == "quit" { return }
      number += 1
      lastStep = Date()
    }
  }

  private func object(_ file: URL) throws -> [String: Any] {
    try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any], "\(file.path) is not a JSON object")
  }

  private func run(_ step: [String: Any]) throws -> [String: Any] {
    switch step["do"] as? String ?? "" {
    case "launch":
      let limit = step["timeout"] as? Double ?? 30
      app.launch()
      let page = app.webViews.firstMatch
      guard page.waitForExistence(timeout: limit) else { throw Refusal(message: "the app launched but showed no web view within \(Int(limit)) s") }
      let drawn = page.descendants(matching: .button).firstMatch
      guard drawn.waitForExistence(timeout: limit) else { throw Refusal(message: "the page drew no button within \(Int(limit)) s") }
      return ["window": frame(app.windows.firstMatch.frame)]
    case "terminate":
      app.terminate()
      return [:]
    case "background":
      XCUIDevice.shared.press(.home)
      guard app.wait(for: .runningBackground, timeout: 10) || app.state == .runningBackgroundSuspended else {
        throw Refusal(message: "the app did not leave the screen within 10 s of the Home button; its state is \(app.state.rawValue)")
      }
      return [:]
    case "activate":
      guard app.state == .runningBackground || app.state == .runningBackgroundSuspended || app.state == .runningForeground else {
        throw Refusal(message: "the app is not running, so there is nothing to bring to the front. Run `relaunch`.")
      }
      app.activate()
      guard app.wait(for: .runningForeground, timeout: 10) else { throw Refusal(message: "the app did not come to the front within 10 s") }
      return ["window": frame(app.windows.firstMatch.frame)]
    case "ping":
      let window = app.windows.firstMatch
      return ["state": app.state.rawValue, "window": app.state == .runningForeground && window.exists ? frame(window.frame) : []]
    case "tap":
      if let at = step["at"] as? [Double], at.count == 2 {
        let point = root(step).coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: at[0], dy: at[1]))
        if let to = step["dragTo"] as? [Double], to.count == 2 {
          point.press(forDuration: step["hold"] as? Double ?? 0.1, thenDragTo: root(step).coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: to[0], dy: to[1])))
        } else if let hold = step["hold"] as? Double { point.press(forDuration: hold) } else { point.tap() }
        return ["frame": [at[0], at[1], 0, 0]]
      }
      let element = try one(step)
      if step["quick"] as? Bool ?? false {
        let matches = try query(step)
        let had = matches.count
        let began = Date()
        element.tap()
        let ended = Date()
        var gone = matches.count < had
        while !gone && Date().timeIntervalSince(ended) < Driver.quickTapGoneWait {
          Thread.sleep(forTimeInterval: 0.1)
          gone = matches.count < had
        }
        return ["began": milliseconds(began), "ended": milliseconds(ended), "gone": gone]
      }
      var held = element.frame
      let settleBy = Date().addingTimeInterval(Driver.frameSettleWait)
      while Date() < settleBy {
        Thread.sleep(forTimeInterval: 0.2)
        let now = element.frame
        if now == held { break }
        held = now
      }
      guard element.isHittable else { throw Refusal(message: "\(describe(step)) is not hittable: it is covered or off the screen, so a tap would not reach it") }
      if let hold = step["hold"] as? Double { element.press(forDuration: hold) } else { element.tap() }
      return ["frame": frame(held)]
    case "wait":
      let limit = step["timeout"] as? Double ?? 10
      let gone = step["gone"] as? Bool ?? false
      let nth = step["nth"] as? Int ?? 1
      let started = Date()
      while true {
        let count = try query(step).count
        if gone ? count < nth : count >= nth { return ["secs": Date().timeIntervalSince(started)] }
        if Date().timeIntervalSince(started) > limit {
          throw Refusal(message: "\(describe(step)) \(gone ? "was still there" : "did not appear") after \(Int(limit * 1000)) ms")
        }
        Thread.sleep(forTimeInterval: 0.1)
      }
    case "type":
      root(step).typeText(step["text"] as? String ?? "")
      return [:]
    case "key":
      let name = step["key"] as? String ?? ""
      var flags: XCUIElement.KeyModifierFlags = []
      for mod in step["mods"] as? [String] ?? [] {
        guard let flag = Driver.modifiers[mod] else { throw Refusal(message: "unknown modifier \"\(mod)\". Use meta, ctrl, alt or shift.") }
        flags.insert(flag)
      }
      guard app.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == true")).firstMatch.exists else {
        guard app.state == .runningForeground else {
          throw Refusal(message: "the app is not running in front, so no key was sent. Run `doctor`.")
        }
        throw Refusal(message: "nothing in the app has the keyboard, and XCUITest sends a key only to an element that has it. Tap a text field first.")
      }
      if let typed = Driver.typedKeys[name], flags.isEmpty {
        app.typeText(typed)
      } else if let arrow = Driver.arrowKeys[name] {
        app.typeKey(arrow, modifierFlags: flags)
      } else if name.count == 1 || name == "Space" {
        app.typeKey(name == "Space" ? " " : name, modifierFlags: flags)
      } else if Driver.typedKeys[name] != nil {
        throw Refusal(message: "the driver cannot send \(name) with a modifier: XCUITest then sends the modifier alone. Send \(name) with no --mod.")
      } else {
        let sendable = (Array(Driver.typedKeys.keys) + Driver.arrowKeys.keys).sorted().joined(separator: " ")
        throw Refusal(message: "the driver cannot send \"\(name)\". It sends one character, or one of: \(sendable)")
      }
      return [:]
    case "rotate":
      guard let to = Driver.orientations[step["to"] as? String ?? ""] else {
        throw Refusal(message: "rotate takes one of: \(Driver.orientations.keys.sorted().joined(separator: " "))")
      }
      XCUIDevice.shared.orientation = to
      Thread.sleep(forTimeInterval: 1)
      return ["window": frame(app.windows.firstMatch.frame)]
    case "tree":
      return ["tree": tree(try root(step).snapshot()), "window": frame(app.windows.firstMatch.frame)]
    case "audit":
      var found: [[String: Any]] = []
      try app.performAccessibilityAudit(for: .all) { issue in
        found.append([
          "issue": issue.compactDescription,
          "detail": issue.detailedDescription,
          "element": issue.element.map { "\(Driver.typeNames[safe: Int($0.elementType.rawValue)] ?? "unknown") \"\($0.label)\"" } ?? "",
        ])
        return true
      }
      return ["issues": found]
    case "screenshot":
      let screens = XCUIScreen.screens
      let index = step["screen"] as? Int ?? 0
      guard index < screens.count else { throw Refusal(message: "the device has \(screens.count) screen(s); there is no screen \(index)") }
      let path = try XCTUnwrap(step["to"] as? String, "screenshot needs a path")
      try screens[index].screenshot().pngRepresentation.write(to: URL(fileURLWithPath: path), options: .withoutOverwriting)
      return ["screens": screens.count]
    case "window":
      if let by = step["drag"] as? [Double], by.count == 2 { return dragResizeHandle(by: CGVector(dx: by[0], dy: by[1])) }
      if let item = step["place"] as? String { return try place(item) }
      if let mode = step["mode"] as? String { return try multitasking(mode) }
      return try resize(min: step["min"] as? Double ?? 0, max: step["max"] as? Double ?? .infinity)
    case "quit":
      return [:]
    default:
      throw Refusal(message: "the driver has no step \"\(step["do"] ?? "")\"")
    }
  }

  private func root(_ step: [String: Any]) -> XCUIApplication {
    if let other = step["in"] as? String { return XCUIApplication(bundleIdentifier: other) }
    return step["springboard"] as? Bool ?? false ? springboard : app
  }

  private func describe(_ step: [String: Any]) -> String {
    let role = step["role"] as? String ?? "any"
    if let name = step["name"] as? String { return "\(role) \"\(name)\"" }
    if let part = step["contains"] as? String { return "\(role) with \"\(part)\" in its name" }
    if let id = step["id"] as? String { return "\(role) with the identifier \"\(id)\"" }
    return role
  }

  private func query(_ step: [String: Any]) throws -> XCUIElementQuery {
    let role = step["role"] as? String ?? "any"
    guard let raw = Driver.typeNames.firstIndex(of: role), let type = XCUIElement.ElementType(rawValue: UInt(raw)) else {
      throw Refusal(message: "unknown role \"\(role)\". Use a role that `snapshot` prints, such as button, switch, textField or staticText, or any.")
    }
    var found = root(step).descendants(matching: type)
    if let name = step["name"] as? String { found = found.matching(NSPredicate(format: "label == %@", name)) }
    if let part = step["contains"] as? String { found = found.matching(NSPredicate(format: "label CONTAINS %@", part)) }
    if let id = step["id"] as? String { found = found.matching(NSPredicate(format: "identifier == %@", id)) }
    return found
  }

  private func one(_ step: [String: Any]) throws -> XCUIElement {
    let found = try query(step)
    _ = found.firstMatch.waitForExistence(timeout: step["timeout"] as? Double ?? 5)
    let count = found.count
    guard count > 0 else { throw Refusal(message: "no element matches \(describe(step)). Run `snapshot` to see what is on the screen.") }
    if let nth = step["nth"] as? Int {
      guard nth >= 1 && nth <= count else { throw Refusal(message: "--nth \(nth) is outside the \(count) element(s) that match \(describe(step))") }
      return found.element(boundBy: nth - 1)
    }
    guard count == 1 else { throw Refusal(message: "\(count) elements match \(describe(step)). Add --nth <n> (from 1).") }
    return found.firstMatch
  }

  private func milliseconds(_ date: Date) -> Double {
    (date.timeIntervalSince1970 * 1000).rounded()
  }

  private func frame(_ rect: CGRect) -> [Double] {
    [rect.origin.x, rect.origin.y, rect.size.width, rect.size.height].map { (Double($0) * 100).rounded() / 100 }
  }

  private func tree(_ node: XCUIElementSnapshot) -> [String: Any] {
    var out: [String: Any] = ["role": Driver.typeNames[safe: Int(node.elementType.rawValue)] ?? "unknown", "frame": frame(node.frame)]
    if !node.label.isEmpty { out["name"] = node.label }
    if !node.identifier.isEmpty { out["id"] = node.identifier }
    if let value = node.value { out["value"] = "\(value)" }
    if let placeholder = node.placeholderValue { out["placeholder"] = placeholder }
    if !node.isEnabled { out["disabled"] = true }
    if node.isSelected { out["selected"] = true }
    if node.hasFocus { out["focused"] = true }
    let children = node.children.map { tree($0) }
    if !children.isEmpty { out["children"] = children }
    return out
  }

  private func identified(_ identifier: String, in root: XCUIApplication) -> XCUIElement {
    root.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@", identifier)).firstMatch
  }

  private func dragResizeHandle(by move: CGVector) -> [String: Any] {
    if app.state != .runningForeground { app.activate() }
    let before = app.windows.firstMatch.frame
    let grabber = identified("resize-grabber", in: springboard)
    let from = grabber.exists ? CGPoint(x: grabber.frame.midX, y: grabber.frame.midY) : CGPoint(x: before.maxX - 3, y: before.maxY - 3)
    let origin = springboard.coordinate(withNormalizedOffset: .zero)
    origin.withOffset(CGVector(dx: from.x, dy: from.y)).press(
      forDuration: 0.3, thenDragTo: origin.withOffset(CGVector(dx: from.x + move.dx, dy: from.y + move.dy)),
      withVelocity: XCUIGestureVelocity(rawValue: 600), thenHoldForDuration: 0.3)
    Thread.sleep(forTimeInterval: 1)
    return ["before": frame(before), "window": frame(app.windows.firstMatch.frame)]
  }

  private func closeZoomMenu() {
    let statusBar = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.005))
    for _ in 0..<2 where identified("Zoom-button", in: springboard).exists {
      statusBar.tap()
      Thread.sleep(forTimeInterval: 0.6)
    }
    app.activate()
  }

  private func place(_ item: String) throws -> [String: Any] {
    if app.state != .runningForeground { app.activate() }
    let controls = identified("window-controls:" + bundle, in: springboard)
    guard controls.waitForExistence(timeout: 5) else {
      throw Refusal(message: "the window has no window controls. A window that fills the screen has none: with Full Screen Apps set `window --mode windowed` or `stage-manager`, then make the window smaller with `window --min 340 --max 420`.")
    }
    controls.tap()
    let zoom = identified("Zoom-button", in: springboard)
    guard zoom.waitForExistence(timeout: 5) else { throw Refusal(message: "a tap on the window controls showed no Zoom button") }
    zoom.press(forDuration: 1.2)
    let choice = springboard.buttons[item]
    guard choice.waitForExistence(timeout: 5) else {
      let offered = springboard.buttons.allElementsBoundByIndex.map(\.label).filter { !$0.isEmpty }
      closeZoomMenu()
      throw Refusal(message: "the window's Zoom menu has no \"\(item)\". SpringBoard's buttons: \(offered.joined(separator: ", "))")
    }
    choice.tap()
    Thread.sleep(forTimeInterval: 1)
    app.activate()
    Thread.sleep(forTimeInterval: 1.5)
    return ["window": frame(app.windows.firstMatch.frame)]
  }

  private func multitasking(_ mode: String) throws -> [String: Any] {
    let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
    let pane = "com.apple.settings.multitaskingAndGestures"
    settings.launch()
    for identifier in [pane, pane + "." + mode] {
      let item = identified(identifier, in: settings)
      guard item.waitForExistence(timeout: 15) else {
        settings.terminate()
        throw Refusal(message: "Settings has no element with the identifier \"\(identifier)\"")
      }
      item.tap()
    }
    Thread.sleep(forTimeInterval: 2)
    settings.terminate()
    app.activate()
    Thread.sleep(forTimeInterval: 1.5)
    return ["window": frame(app.windows.firstMatch.frame)]
  }

  private func resize(min: Double, max: Double) throws -> [String: Any] {
    let wanted = max.isFinite ? (min + max) / 2 : min
    var tries: [[Double]] = []
    for _ in 0..<8 {
      if app.state != .runningForeground { app.activate() }
      let window = app.windows.firstMatch.frame
      tries.append(frame(window))
      if Double(window.width) >= min && Double(window.width) <= max { return ["window": frame(window), "tries": tries] }
      let grabber = springboard.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@", "resize-grabber")).firstMatch
      let from = grabber.exists ? CGPoint(x: grabber.frame.midX, y: grabber.frame.midY) : CGPoint(x: window.maxX - 3, y: window.maxY - 3)
      var move = wanted - Double(window.width)
      if abs(move) < 12 { move = move < 0 ? -12 : 12 }
      let origin = springboard.coordinate(withNormalizedOffset: .zero)
      origin.withOffset(CGVector(dx: from.x, dy: from.y)).press(
        forDuration: 0.3, thenDragTo: origin.withOffset(CGVector(dx: from.x + CGFloat(move), dy: from.y)),
        withVelocity: XCUIGestureVelocity(rawValue: 600), thenHoldForDuration: 0.3)
      Thread.sleep(forTimeInterval: 1)
    }
    throw Refusal(message: "the window did not reach a width from \(min) to \(max) points in 8 drags of the resize handle. Widths seen: \(tries.map { "\($0[2])" }.joined(separator: ", "))")
  }
}

extension Array {
  subscript(safe index: Int) -> Element? {
    indices.contains(index) ? self[index] : nil
  }
}
