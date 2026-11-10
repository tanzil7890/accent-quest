// Draws the app icon: a blue-to-violet square with a white speech bubble holding a waveform.
// 1024×1024, no transparency (App Store rule). Run from the repo root:
//   swift apps/ios/scripts/make-icon.swift apps/ios/AccentQuest/Assets.xcassets/AppIcon.appiconset/AppIcon.png
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let size = 1024
let out = CommandLine.arguments.dropFirst().first ?? "AppIcon.png"

func rgb(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(
        srgbRed: CGFloat((hex >> 16) & 0xFF) / 255,
        green: CGFloat((hex >> 8) & 0xFF) / 255,
        blue: CGFloat(hex & 0xFF) / 255,
        alpha: alpha
    )
}

let space = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(
    data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: space,
    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
)!
let s = CGFloat(size)

// Background: brand blue (top left) to violet (bottom right). Core Graphics' origin is bottom left.
let background = CGGradient(colorsSpace: space, colors: [rgb(0x4F5BFF), rgb(0x7C4DFF)] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(background, start: CGPoint(x: 0, y: s), end: CGPoint(x: s, y: 0), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])

// Soft light in the top right.
let glow = CGGradient(colorsSpace: space, colors: [rgb(0xFFFFFF, 0.16), rgb(0xFFFFFF, 0)] as CFArray, locations: [0, 1])!
ctx.drawRadialGradient(glow, startCenter: CGPoint(x: s * 0.82, y: s * 0.86), startRadius: 0, endCenter: CGPoint(x: s * 0.82, y: s * 0.86), endRadius: s * 0.55, options: [])

// The speech bubble, with its tail at the bottom left.
let bubble = CGRect(x: s * 0.17, y: s * 0.30, width: s * 0.66, height: s * 0.46)
let path = CGMutablePath()
path.addRoundedRect(in: bubble, cornerWidth: s * 0.13, cornerHeight: s * 0.13)
path.move(to: CGPoint(x: s * 0.27, y: s * 0.33))
path.addLine(to: CGPoint(x: s * 0.22, y: s * 0.17))
path.addLine(to: CGPoint(x: s * 0.42, y: s * 0.31))
path.closeSubpath()
ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.012), blur: s * 0.04, color: rgb(0x2A1A80, 0.35))
ctx.setFillColor(rgb(0xFFFFFF))
ctx.addPath(path)
ctx.fillPath()
ctx.setShadow(offset: .zero, blur: 0, color: nil)

// The waveform: five rounded bars in the brand blue; the middle one is the gold "you got it" bar.
let heights: [CGFloat] = [0.36, 0.68, 1.0, 0.68, 0.36]
let barWidth = s * 0.062
let gap = s * 0.04
let maxHeight = bubble.height * 0.62
let total = CGFloat(heights.count) * barWidth + CGFloat(heights.count - 1) * gap
var x = bubble.midX - total / 2
for (i, h) in heights.enumerated() {
    let height = maxHeight * h
    let bar = CGRect(x: x, y: bubble.midY - height / 2, width: barWidth, height: height)
    ctx.setFillColor(i == 2 ? rgb(0xFFBE1A) : rgb(0x4F5BFF))
    ctx.addPath(CGPath(roundedRect: bar, cornerWidth: barWidth / 2, cornerHeight: barWidth / 2, transform: nil))
    ctx.fillPath()
    x += barWidth + gap
}

let image = ctx.makeImage()!
let url = URL(fileURLWithPath: out)
let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dest, image, nil)
guard CGImageDestinationFinalize(dest) else { fatalError("couldn't write \(out)") }
print("wrote \(out) (\(size)×\(size), no alpha)")
