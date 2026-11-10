// swift-tools-version: 5.9
import PackageDescription

// The Accent Quest API client for the iPhone app. The Swift code is generated at build time
// by Apple's swift-openapi-generator from Sources/AccentQuestAPI/openapi.json, which
// `npm run swift:export` copies from the backend. Add this package to the Xcode project.
let package = Package(
    name: "AccentQuestAPI",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "AccentQuestAPI", targets: ["AccentQuestAPI"])],
    dependencies: [
        .package(url: "https://github.com/apple/swift-openapi-generator", exact: "1.14.2"),
        .package(url: "https://github.com/apple/swift-openapi-runtime", exact: "1.13.3"),
        .package(url: "https://github.com/apple/swift-openapi-urlsession", exact: "1.4.0"),
        .package(url: "https://github.com/apple/swift-http-types", exact: "1.8.0"),
    ],
    targets: [
        .target(
            name: "AccentQuestAPI",
            dependencies: [
                .product(name: "OpenAPIRuntime", package: "swift-openapi-runtime"),
                .product(name: "OpenAPIURLSession", package: "swift-openapi-urlsession"),
                .product(name: "HTTPTypes", package: "swift-http-types"),
            ],
            plugins: [.plugin(name: "OpenAPIGenerator", package: "swift-openapi-generator")]
        ),
        .testTarget(
            name: "AccentQuestAPITests",
            dependencies: ["AccentQuestAPI"],
            resources: [.copy("Fixtures")]
        ),
    ]
)
