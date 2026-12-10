// swift-tools-version:5.9

import PackageDescription

let package = Package(
    name: "tauri-plugin-companions",
    platforms: [
        .macOS(.v10_13),
        .iOS(.v17),
    ],
    products: [
        .library(
            name: "tauri-plugin-companions",
            type: .static,
            targets: ["tauri-plugin-companions"])
    ],
    dependencies: [
        .package(name: "Tauri", path: "../.tauri/tauri-api")
    ],
    targets: [
        .target(
            name: "tauri-plugin-companions",
            dependencies: [
                .byName(name: "Tauri")
            ],
            path: "Sources")
    ]
)
