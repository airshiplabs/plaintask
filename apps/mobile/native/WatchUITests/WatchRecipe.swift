import XCTest

final class WatchRecipe: XCTestCase {
  private let app = XCUIApplication()
  private let reach: TimeInterval = 20

  override func setUp() {
    continueAfterFailure = false
    app.launch()
  }

  private func keep(_ name: String) throws {
    let shot = XCUIScreen.main.screenshot()
    if let folder = ProcessInfo.processInfo.environment["PLAINTASK_EVIDENCE"] {
      try shot.pngRepresentation.write(to: URL(fileURLWithPath: folder).appendingPathComponent(name + ".png"))
    }
    let attachment = XCTAttachment(screenshot: shot)
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  private func task(_ title: String) -> XCUIElement { app.buttons["Complete: " + title] }

  func testTheWatchShowsCapturesAndCompletesThePhonesTasks() throws {
    for title in ["Buy milk", "Call mum", "Water plants"] {
      XCTAssertTrue(task(title).waitForExistence(timeout: reach), "Inbox has no \(title)")
    }
    XCTAssertFalse(task("Done already").exists, "a done task shows in the Inbox")
    XCTAssertFalse(task("Pay rent").exists, "a Today task shows in the Inbox")
    try keep("watch-inbox")

    app.buttons["New task"].firstMatch.tap()
    let field = app.textFields["Task"]
    XCTAssertTrue(field.waitForExistence(timeout: reach), "New task opened no field named Task")
    field.tap()
    let system = XCUIApplication(bundleIdentifier: "com.apple.QuickboardViewService")
    XCTAssertTrue(system.buttons["Done"].waitForExistence(timeout: reach), "the field opened no text input screen")
    try keep("watch-text-input")
    for letter in "Tiles" { system.keys.matching(NSPredicate(format: "label ==[c] %@", String(letter))).firstMatch.tap() }
    system.buttons["Done"].tap()
    XCTAssertTrue(app.buttons["Add task"].waitForExistence(timeout: reach))
    app.buttons["Add task"].tap()
    XCTAssertTrue(app.staticTexts["Added to Inbox: Tiles"].waitForExistence(timeout: reach), "the watch did not say Added to Inbox: Tiles")
    try keep("watch-added")

    task("Buy milk").tap()
    XCTAssertTrue(app.staticTexts["Completed: Buy milk"].waitForExistence(timeout: reach), "the watch did not say Completed: Buy milk")
    XCTAssertFalse(task("Buy milk").exists, "Buy milk still shows after its tick")
    try keep("watch-completed")

    for _ in 0..<4 where !task("Pay rent").waitForExistence(timeout: 3) { app.swipeUp() }
    XCTAssertTrue(task("Pay rent").exists, "Today has no Pay rent")
    XCTAssertTrue(app.staticTexts["Today"].exists, "the second page is not named Today")
    try keep("watch-today")
  }
}
