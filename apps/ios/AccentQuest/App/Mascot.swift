import SwiftUI

/// The app's buddy: a little speech bubble with a face (it matches the app icon). It blinks,
/// bobs, and shows how things are going.
struct Mascot: View {
    enum Mood { case happy, excited, thinking, sad }

    var mood: Mood = .happy
    var size: CGFloat = 72
    /// Bob up and down while idle.
    var idle = true

    @State private var blink = false
    @State private var bounce = false

    var body: some View {
        ZStack {
            bodyShape
            face
        }
        .frame(width: size, height: size)
        .scaleEffect(bounce ? 1.12 : 1, anchor: .bottom)
        .modifier(OptionalBob(on: idle, amount: size * 0.05))
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(Double.random(in: 2.2...4.5)))
                withAnimation(.easeInOut(duration: 0.07)) { blink = true }
                try? await Task.sleep(for: .seconds(0.13))
                withAnimation(.easeInOut(duration: 0.07)) { blink = false }
            }
        }
        .onChange(of: mood) {
            withAnimation(.spring(response: 0.2, dampingFraction: 0.4)) { bounce = true }
            Task {
                try? await Task.sleep(for: .seconds(0.18))
                withAnimation(.spring(response: 0.35, dampingFraction: 0.5)) { bounce = false }
            }
        }
        .accessibilityHidden(true)
    }

    // MARK: Body

    private var bodyShape: some View {
        let s = size
        return ZStack {
            // The tail, bottom left, like a speech bubble.
            Path { p in
                p.move(to: CGPoint(x: s * 0.22, y: s * 0.74))
                p.addLine(to: CGPoint(x: s * 0.14, y: s * 0.98))
                p.addLine(to: CGPoint(x: s * 0.44, y: s * 0.80))
                p.closeSubpath()
            }
            .fill(Theme.violet)
            RoundedRectangle(cornerRadius: s * 0.32, style: .continuous)
                .fill(LinearGradient(colors: [Theme.brand, Theme.violet], startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: s, height: s * 0.8)
                .position(x: s / 2, y: s * 0.42)
            // A shine on the top left.
            Ellipse()
                .fill(.white.opacity(0.22))
                .frame(width: s * 0.36, height: s * 0.14)
                .rotationEffect(.degrees(-18))
                .position(x: s * 0.3, y: s * 0.13)
        }
        .frame(width: s, height: s)
    }

    // MARK: Face

    private var face: some View {
        let s = size
        return ZStack {
            eye.position(x: s * 0.33, y: s * 0.36)
            eye.position(x: s * 0.67, y: s * 0.36)
            // Rosy cheeks.
            Ellipse().fill(Color(hex: 0xFF8FB1).opacity(0.75)).frame(width: s * 0.13, height: s * 0.07).position(x: s * 0.18, y: s * 0.52)
            Ellipse().fill(Color(hex: 0xFF8FB1).opacity(0.75)).frame(width: s * 0.13, height: s * 0.07).position(x: s * 0.82, y: s * 0.52)
            mouth.position(x: s * 0.5, y: s * 0.58)
        }
        .frame(width: s, height: s)
    }

    @ViewBuilder
    private var eye: some View {
        let s = size
        if mood == .excited {
            // Happy squint: ^
            Path { p in
                p.move(to: CGPoint(x: 0, y: s * 0.07))
                p.addQuadCurve(to: CGPoint(x: s * 0.16, y: s * 0.07), control: CGPoint(x: s * 0.08, y: -s * 0.05))
            }
            .stroke(.white, style: StrokeStyle(lineWidth: s * 0.05, lineCap: .round))
            .frame(width: s * 0.16, height: s * 0.08)
        } else {
            ZStack {
                Ellipse().fill(.white).frame(width: s * 0.2, height: s * 0.24)
                Circle()
                    .fill(Theme.ink)
                    .frame(width: s * 0.12, height: s * 0.12)
                    .offset(x: mood == .thinking ? s * 0.035 : 0, y: mood == .thinking ? -s * 0.04 : mood == .sad ? s * 0.04 : s * 0.02)
                Circle()
                    .fill(.white)
                    .frame(width: s * 0.04, height: s * 0.04)
                    .offset(x: s * 0.025 + (mood == .thinking ? s * 0.035 : 0), y: mood == .thinking ? -s * 0.065 : mood == .sad ? s * 0.015 : -s * 0.005)
            }
            .scaleEffect(x: 1, y: blink ? 0.08 : 1)
        }
    }

    @ViewBuilder
    private var mouth: some View {
        let s = size
        switch mood {
        case .happy:
            Path { p in
                p.move(to: .zero)
                p.addQuadCurve(to: CGPoint(x: s * 0.24, y: 0), control: CGPoint(x: s * 0.12, y: s * 0.13))
            }
            .stroke(.white, style: StrokeStyle(lineWidth: s * 0.045, lineCap: .round))
            .frame(width: s * 0.24, height: s * 0.08)
        case .excited:
            ZStack(alignment: .bottom) {
                MouthShape().fill(Theme.ink)
                Ellipse().fill(Color(hex: 0xFF6B8B)).frame(width: s * 0.13, height: s * 0.07).offset(y: -s * 0.012)
            }
            .frame(width: s * 0.26, height: s * 0.15)
            .clipShape(MouthShape())
        case .thinking:
            Capsule().fill(.white).frame(width: s * 0.11, height: s * 0.04).offset(x: s * 0.05)
        case .sad:
            Path { p in
                p.move(to: CGPoint(x: 0, y: s * 0.06))
                p.addQuadCurve(to: CGPoint(x: s * 0.18, y: s * 0.06), control: CGPoint(x: s * 0.09, y: -s * 0.03))
            }
            .stroke(.white, style: StrokeStyle(lineWidth: s * 0.045, lineCap: .round))
            .frame(width: s * 0.18, height: s * 0.07)
        }
    }

    /// An open "D" mouth.
    private struct MouthShape: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            p.move(to: CGPoint(x: r.minX, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
            p.addQuadCurve(to: CGPoint(x: r.minX, y: r.minY), control: CGPoint(x: r.midX, y: r.maxY * 1.9))
            p.closeSubpath()
            return p
        }
    }

    private struct OptionalBob: ViewModifier {
        let on: Bool
        let amount: CGFloat
        func body(content: Content) -> some View {
            if on { content.bob(amount) } else { content }
        }
    }
}

/// The buddy saying something, in a speech bubble.
struct MascotSays: View {
    let text: String
    var mood: Mascot.Mood = .happy
    var size: CGFloat = 64

    var body: some View {
        HStack(alignment: .center, spacing: 6) {
            Mascot(mood: mood, size: size)
            Text(text)
                .font(.system(.body, design: .rounded).weight(.bold))
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 14)
                .padding(.vertical, 11)
                .background(BubbleShape().fill(Theme.surface))
                .overlay(BubbleShape().stroke(Theme.line, lineWidth: 2))
                .padding(.leading, 8)
        }
    }

    /// A rounded box with a little point on the left, towards the buddy.
    private struct BubbleShape: Shape {
        func path(in r: CGRect) -> Path {
            let box = r.insetBy(dx: 0, dy: 0)
            var p = Path(roundedRect: box, cornerRadius: 16, style: .continuous)
            p.move(to: CGPoint(x: box.minX + 1, y: box.midY - 7))
            p.addLine(to: CGPoint(x: box.minX - 9, y: box.midY))
            p.addLine(to: CGPoint(x: box.minX + 1, y: box.midY + 7))
            return p
        }
    }
}

#Preview {
    VStack(spacing: 20) {
        HStack { ForEach([Mascot.Mood.happy, .excited, .thinking, .sad], id: \.self) { Mascot(mood: $0, size: 80) } }
        MascotSays(text: "Ready for today's speaking quest?")
    }
    .padding()
}
