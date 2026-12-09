// swift-tools-version: 5.9
// T-275: the "记灵感" piece shared by the Developer and Sora iPhone apps (Sora references the same package later).
// Everything here is app-neutral: the app supplies its App Group, its name and an IdeaBackend that talks to its own server.
import PackageDescription

let package = Package(
    name: "DigitaqIdeaKit",
    platforms: [.iOS("26.0")],
    products: [.library(name: "DigitaqIdeaKit", targets: ["DigitaqIdeaKit"])],
    targets: [
        .target(name: "DigitaqIdeaKit"),
        .testTarget(name: "DigitaqIdeaKitTests", dependencies: ["DigitaqIdeaKit"]),
    ]
)
