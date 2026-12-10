import SwiftUI

@main
struct PlaintaskWatchApp: App {
  @StateObject private var phone = PhoneLink()

  var body: some Scene {
    WindowGroup {
      NavigationStack {
        TabView {
          TaskList(view: .inbox, phone: phone)
          TaskList(view: .today, phone: phone)
        }
        .tabViewStyle(.verticalPage)
      }
    }
  }
}

struct TaskList: View {
  let view: CountedView
  @ObservedObject var phone: PhoneLink
  @State private var capturing = false
  @State private var title = ""

  private var rows: [TaskRow] { phone.views[view.id] ?? [] }
  private var emptyState: String { view.id == "inbox" ? "Inbox zero" : "All clear for today" }

  var body: some View {
    List {
      if let refusal = phone.refusal {
        Text(refusal).plaintaskFont(PlaintaskTokens.textCallout).foregroundStyle(PlaintaskTokens.danger.color(for: .dark))
      } else if let said = phone.said {
        Text(said).plaintaskFont(PlaintaskTokens.textCallout).foregroundStyle(PlaintaskTokens.muted.color(for: .dark))
      }
      if rows.isEmpty {
        Text(emptyState).plaintaskFont(PlaintaskTokens.textBody).foregroundStyle(PlaintaskTokens.muted.color(for: .dark))
      }
      ForEach(rows, id: \.self) { row in
        Button { phone.done(row, in: view.id) } label: {
          HStack(spacing: PlaintaskTokens.space2) {
            Image(systemName: "circle").font(.system(size: PlaintaskTokens.sizeCheck)).foregroundStyle(PlaintaskTokens.muted.color(for: .dark))
            Text(row.title).plaintaskFont(PlaintaskTokens.textHeadline)
          }
        }
        .accessibilityLabel("Complete: \(row.title)")
      }
    }
    .navigationTitle(view.title)
    .toolbar {
      if view.id == "inbox" {
        ToolbarItem(placement: .topBarTrailing) {
          Button { capturing = true } label: { Image(systemName: "plus") }
            .accessibilityLabel("New task")
        }
      }
    }
    .sheet(isPresented: $capturing) {
      VStack(spacing: PlaintaskTokens.space2) {
        TextField("Task", text: $title)
        Button("Add task") {
          phone.capture(title)
          title = ""
          capturing = false
        }
        .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
    }
    .onAppear { phone.ask() }
  }
}
