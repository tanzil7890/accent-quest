import SwiftUI

/// The website's colors, so the app feels like the same product.
enum Theme {
    static let brand = Color(red: 0.310, green: 0.357, blue: 1.0)
    static let good = Color(red: 0.129, green: 0.769, blue: 0.365)
    static let bad = Color(red: 0.957, green: 0.247, blue: 0.369)
    static let gold = Color(red: 1.0, green: 0.745, blue: 0.102)
    static let flame = Color(red: 1.0, green: 0.455, blue: 0.090)
    static let violet = Color(red: 0.486, green: 0.302, blue: 1.0)

    /// Green from 85, gold from 70, red below.
    static func tone(_ score: Double) -> Color {
        score >= 85 ? good : score >= 70 ? gold : bad
    }
}

/// A rounded panel.
struct Card<Content: View>: View {
    var padding: CGFloat = 16
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18))
    }
}

/// The big button at the bottom of a screen.
struct BigButton: View {
    let title: String
    var color: Color = Theme.brand
    var systemImage: String?
    var disabled = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let systemImage { Image(systemName: systemImage) }
                Text(title).fontWeight(.bold)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 15)
            .background(disabled ? Color.gray.opacity(0.35) : color, in: RoundedRectangle(cornerRadius: 16))
            .foregroundStyle(.white)
        }
        .disabled(disabled)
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
            .background(Theme.tone(score), in: Circle())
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
