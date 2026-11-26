import SwiftUI
import UIKit

/// The website's colors and its playful style: chunky 3D buttons, thick borders, rounded type.
enum Theme {
    static let brand = Color(hex: 0x4F5BFF)
    static let brandDark = Color(hex: 0x3540D4)
    static let good = Color(hex: 0x21C45D)
    static let goodDark = Color(hex: 0x15983F)
    static let bad = Color(hex: 0xF43F5E)
    static let badDark = Color(hex: 0xC81E43)
    static let gold = Color(hex: 0xFFBE1A)
    static let goldDark = Color(hex: 0xD99600)
    static let flame = Color(hex: 0xFF7417)
    static let flameDark = Color(hex: 0xD45A08)
    static let violet = Color(hex: 0x7C4DFF)
    static let violetDark = Color(hex: 0x5B2FD6)
    static let sky = Color(hex: 0x0EA5E9)

    /// Soft backgrounds (opaque, so 3D buttons can sit on them).
    static let goodSoft = Color(light: 0xE5F9EC, dark: UIColor(red: 0.07, green: 0.22, blue: 0.12, alpha: 1))
    static let badSoft = Color(light: 0xFFE6EB, dark: UIColor(red: 0.27, green: 0.08, blue: 0.12, alpha: 1))
    static let goldSoft = Color(light: 0xFFF4D6, dark: UIColor(red: 0.27, green: 0.21, blue: 0.05, alpha: 1))
    static let brandSoft = Color(light: 0xECEEFF, dark: UIColor(red: 0.12, green: 0.13, blue: 0.3, alpha: 1))

    /// Light: the website's canvas and borders; dark: the system's.
    static let canvas = Color(light: 0xF4F5FB, dark: UIColor.systemBackground)
    static let surface = Color(light: 0xFFFFFF, dark: UIColor.secondarySystemBackground)
    static let line = Color(light: 0xE4E6F0, dark: UIColor.white.withAlphaComponent(0.12))
    static let ink = Color(light: 0x1C2039, dark: UIColor.label)
    static let muted = Color(light: 0x7C819F, dark: UIColor.secondaryLabel)

    /// Each course's own color: Accent blue, Clear & Confident orange.
    static func course(_ track: String) -> Color { track == "confident" ? flame : brand }

    /// Green from 85, gold from 70, red below.
    static func tone(_ score: Double) -> Color {
        score >= 85 ? good : score >= 70 ? gold : bad
    }

    /// The color of a course phase (the server sends sky, violet, amber or emerald).
    static func phase(_ name: String) -> Color {
        switch name {
        case "sky": return sky
        case "violet": return Color(hex: 0x8B5CF6)
        case "amber": return Color(hex: 0xF59E0B)
        case "emerald": return Color(hex: 0x10B981)
        default: return brand
        }
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }

    init(light: UInt32, dark: UIColor) {
        let lightColor = UIColor(red: CGFloat((light >> 16) & 0xFF) / 255, green: CGFloat((light >> 8) & 0xFF) / 255, blue: CGFloat(light & 0xFF) / 255, alpha: 1)
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? dark : lightColor })
    }

    /// The same hue, darker: the "side" of a 3D button.
    func shade(_ amount: CGFloat = 0.22) -> Color {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        guard UIColor(self).getHue(&h, saturation: &s, brightness: &b, alpha: &a) else { return self }
        return Color(hue: h, saturation: min(1, s * 1.05), brightness: b * (1 - amount), opacity: a)
    }
}

// MARK: - Buttons

/// A chunky button that sits on a darker "side" and presses down when tapped.
struct ChunkyButtonStyle: ButtonStyle {
    var color: Color = Theme.brand
    var shade: Color?
    var foreground: Color = .white
    var radius: CGFloat = 16
    var depth: CGFloat = 5

    func makeBody(configuration: Configuration) -> some View {
        ChunkyBody(configuration: configuration, color: color, shade: shade ?? color.shade(), foreground: foreground, radius: radius, depth: depth)
    }

    private struct ChunkyBody: View {
        let configuration: Configuration
        let color: Color
        let shade: Color
        let foreground: Color
        let radius: CGFloat
        let depth: CGFloat
        @Environment(\.isEnabled) private var enabled

        var body: some View {
            let pressed = configuration.isPressed && enabled
            let face = enabled ? color : Color(light: 0xE4E6F0, dark: .tertiarySystemFill)
            let side = enabled ? shade : Color(light: 0xCFD2E0, dark: .quaternarySystemFill)
            configuration.label
                .foregroundStyle(enabled ? foreground : Theme.muted)
                .background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(face))
                // An opaque base, so a tinted (see-through) face doesn't show the side through it.
                .background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(Theme.surface))
                // Only the press itself springs: a bar sliding away must carry face and side together.
                .modifier(PressOffset(y: pressed ? depth : 0))
                .animation(.spring(response: 0.18, dampingFraction: 0.55), value: pressed)
                .background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(side).offset(y: depth))
                .padding(.bottom, depth)
                .sensoryFeedback(.impact(flexibility: .soft, intensity: 0.6), trigger: pressed) { _, now in now }
        }
    }
}

/// Moves the face down while pressed, as a geometry effect (a render offset, not a layout change).
private struct PressOffset: GeometryEffect {
    var y: CGFloat
    var animatableData: CGFloat {
        get { y }
        set { y = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: 0, y: y))
    }
}

/// White button with a grey side (secondary actions).
extension ChunkyButtonStyle {
    static var plainWhite: ChunkyButtonStyle {
        ChunkyButtonStyle(color: Theme.surface, shade: Theme.line, foreground: Theme.brand)
    }
}

/// The big button at the bottom of a screen.
struct BigButton: View {
    let title: String
    var color: Color = Theme.brand
    var systemImage: String?
    var disabled = false
    /// White with a colored label (secondary actions).
    var secondary = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let systemImage { Image(systemName: systemImage) }
                Text(title.uppercased()).tracking(0.6)
            }
            .font(.system(.headline, design: .rounded).weight(.heavy))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 15)
            .padding(.horizontal, 10)
            .overlay {
                if secondary { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.line, lineWidth: 2) }
            }
        }
        .buttonStyle(secondary ? ChunkyButtonStyle(color: Theme.surface, shade: Theme.line, foreground: color) : ChunkyButtonStyle(color: color))
        .disabled(disabled)
    }
}

// MARK: - Surfaces

/// A rounded panel with a thick border and a little depth, like the website's cards.
struct Card<Content: View>: View {
    var padding: CGFloat = 16
    var tint: Color?
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(tint?.opacity(0.1) ?? Theme.surface))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(tint?.opacity(0.35) ?? Theme.line, lineWidth: 2))
            .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(tint?.opacity(0.35) ?? Theme.line).offset(y: 3))
            .padding(.bottom, 3)
    }
}

/// A thick rounded progress bar with a shine on the fill.
struct ChunkyBar: View {
    let value: Double
    var color: Color = Theme.good
    var height: CGFloat = 14

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(Theme.line)
                Capsule()
                    .fill(color)
                    .frame(width: max(value > 0 ? height : 0, geo.size.width * min(1, max(0, value))))
                    .overlay(alignment: .top) {
                        Capsule().fill(.white.opacity(0.35)).frame(height: height * 0.28).padding(.horizontal, height * 0.45).padding(.top, height * 0.2)
                    }
            }
        }
        .frame(height: height)
        .animation(.spring(response: 0.5, dampingFraction: 0.75), value: value)
        .accessibilityElement()
        .accessibilityValue("\(Int(value * 100)) percent")
    }
}

/// A ring that fills up (daily goal, level progress, score).
struct ProgressRing: View {
    let value: Double
    var color: Color = Theme.brand
    var done: Color = Theme.gold
    var lineWidth: CGFloat = 7

    var body: some View {
        ZStack {
            Circle().stroke(Theme.line, lineWidth: lineWidth)
            Circle()
                .trim(from: 0, to: min(1, max(0, value)))
                .stroke(value >= 1 ? done : color, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
        .animation(.spring(response: 0.7, dampingFraction: 0.8), value: value)
    }
}

/// A small rounded counter in the top bar (streak, XP…).
struct StatPill: View {
    let systemImage: String
    let value: String
    let color: Color
    var dimmed = false

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: systemImage).symbolRenderingMode(.hierarchical)
            Text(value).monospacedDigit()
        }
        .font(.system(.headline, design: .rounded).weight(.heavy))
        .foregroundStyle(dimmed ? Theme.muted : color)
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(Capsule().fill((dimmed ? Theme.muted : color).opacity(0.12)))
    }
}

/// A score in a colored circle.
struct ScoreBadge: View {
    let score: Double
    var size: CGFloat = 64

    var body: some View {
        Text("\(Int(score.rounded()))")
            .font(.system(size: size * 0.38, weight: .black, design: .rounded))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Circle().fill(Theme.tone(score)))
            .background(Circle().fill(Theme.tone(score).shade()).offset(y: size * 0.05))
            .accessibilityLabel("Score \(Int(score.rounded()))")
    }
}

/// A message that something went wrong, with an optional retry.
struct ErrorBanner: View {
    let message: String
    var retry: (() -> Void)?

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.bad)
            Text(message).font(.subheadline.weight(.semibold))
            Spacer(minLength: 0)
            if let retry { Button("Retry", action: retry).font(.subheadline.bold()) }
        }
        .padding(12)
        .background(Theme.bad.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
    }
}

extension View {
    /// The card look (surface, thick border, a little depth) for any view.
    func panel(_ radius: CGFloat = 18) -> some View {
        self
            .background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(Theme.surface))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Theme.line, lineWidth: 2))
            .background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(Theme.line).offset(y: 3))
            .padding(.bottom, 3)
    }
}

// MARK: - Motion

/// Appears with a little bounce.
struct PopIn: ViewModifier {
    var delay: Double = 0
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .scaleEffect(shown ? 1 : 0.6)
            .opacity(shown ? 1 : 0)
            .onAppear {
                withAnimation(.spring(response: 0.45, dampingFraction: 0.55).delay(delay)) { shown = true }
            }
    }
}

/// Slides up and fades in.
struct RiseIn: ViewModifier {
    var delay: Double = 0
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .offset(y: shown ? 0 : 16)
            .opacity(shown ? 1 : 0)
            .onAppear {
                withAnimation(.spring(response: 0.5, dampingFraction: 0.8).delay(delay)) { shown = true }
            }
    }
}

/// Bobs up and down gently, forever.
struct Bob: ViewModifier {
    var amount: CGFloat = 6
    @State private var up = false

    func body(content: Content) -> some View {
        content
            .offset(y: up ? -amount : 0)
            .onAppear {
                withAnimation(.easeInOut(duration: 1.2).repeatForever(autoreverses: true)) { up = true }
            }
    }
}

/// A sideways shake (a wrong answer). Bump `trigger` to shake.
struct Shake: GeometryEffect {
    var trigger: CGFloat
    var animatableData: CGFloat {
        get { trigger }
        set { trigger = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: 8 * sin(trigger * .pi * 4), y: 0))
    }
}

extension View {
    func popIn(delay: Double = 0) -> some View { modifier(PopIn(delay: delay)) }
    func riseIn(delay: Double = 0) -> some View { modifier(RiseIn(delay: delay)) }
    func bob(_ amount: CGFloat = 6) -> some View { modifier(Bob(amount: amount)) }
    func shake(_ trigger: Int) -> some View {
        modifier(Shake(trigger: CGFloat(trigger))).animation(.linear(duration: 0.4), value: trigger)
    }
}

// MARK: - Confetti

/// A burst of confetti from the top of the view, each time `trigger` changes (and on appear when `onAppear`).
struct ConfettiBurst: View {
    var trigger: Int
    var onAppear = true

    private struct Piece {
        let x: CGFloat, vx: CGFloat, vy: CGFloat, spin: Double, size: CGFloat, color: Color, circle: Bool, delay: Double
    }

    @State private var pieces: [Piece] = []
    @State private var start = Date.distantPast

    private static let colors: [Color] = [Theme.brand, Theme.gold, Theme.good, Theme.bad, Theme.sky, Theme.violet]

    var body: some View {
        TimelineView(.animation(paused: pieces.isEmpty)) { timeline in
            Canvas { context, size in
                let elapsed = timeline.date.timeIntervalSince(start)
                for piece in pieces {
                    let t = elapsed - piece.delay
                    guard t > 0 else { continue }
                    let x = piece.x * size.width + piece.vx * t
                    let y = size.height * 0.28 + piece.vy * t + 0.5 * 900 * t * t
                    guard y < size.height + 40 else { continue }
                    var c = context
                    c.opacity = t < 2.2 ? 1 : max(0, 1 - (t - 2.2) / 0.6)
                    c.translateBy(x: x, y: y)
                    c.rotate(by: .degrees(piece.spin * t))
                    let rect = CGRect(x: -piece.size / 2, y: -piece.size / 4, width: piece.size, height: piece.circle ? piece.size : piece.size / 2)
                    c.fill(piece.circle ? Path(ellipseIn: rect) : Path(rect), with: .color(piece.color))
                }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear { if onAppear { burst() } }
        .onChange(of: trigger) { burst() }
    }

    private func burst() {
        start = Date()
        pieces = (0..<120).map { i in
            Piece(
                x: .random(in: 0.3...0.7),
                vx: .random(in: -260...260),
                vy: .random(in: -720 ... -300),
                spin: .random(in: -540...540),
                size: .random(in: 7...12),
                color: Self.colors[i % Self.colors.count],
                circle: i % 4 == 0,
                delay: i < 70 ? 0 : 0.25
            )
        }
        Task {
            try? await Task.sleep(for: .seconds(3.2))
            pieces = []
        }
    }
}
