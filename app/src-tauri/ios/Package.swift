// swift-tools-version:5.3
// RealLine's iPhone code, built and linked into the app by build.rs. ".tauri/tauri-api" is a
// copy of Tauri's own Swift library that build.rs puts there (not kept in git).

import PackageDescription

let package = Package(
  name: "RealLineCapture",
  platforms: [
    .macOS(.v10_13),
    .iOS(.v13),
  ],
  products: [
    .library(name: "RealLineCapture", type: .static, targets: ["RealLineCapture"])
  ],
  dependencies: [
    .package(name: "Tauri", path: ".tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "RealLineCapture",
      dependencies: [.byName(name: "Tauri")],
      path: "Sources"
    )
  ]
)
