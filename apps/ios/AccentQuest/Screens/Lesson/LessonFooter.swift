import SwiftUI

/// The answer bar pinned to the bottom of an exercise: how it went, and what to do next.
/// Exercises set it on the lesson (`run.footer`); the lesson screen shows it.
struct LessonFooter: Equatable {
    enum Tone { case good, ok, bad }

    struct Action {
        let title: String
        var systemImage: String?
        let run: @MainActor () -> Void
    }

    var tone: Tone
    var title: String
    var detail: String?
    var primary: Action
    var secondary: Action?
    /// Overrides the tone's icon (a low speaking score gets a thumbs-up, not a cross).
    var icon: String?
    let id = UUID()

    static func == (a: LessonFooter, b: LessonFooter) -> Bool { a.id == b.id }

    private static let cheers = ["Nice!", "Great job!", "You got it!", "Spot on!", "Awesome!", "Excellent!"]

    /// A tap exercise (listening, choice, stress, odd one out).
    static func answer(correct: Bool, detail: String?, seed: Int, onContinue: @escaping @MainActor () -> Void) -> LessonFooter {
        LessonFooter(
            tone: correct ? .good : .bad,
            title: correct ? cheers[seed % cheers.count] : "Not quite",
            detail: detail,
            primary: Action(title: correct ? "Continue" : "Got it", run: onContinue)
        )
    }

    /// A spoken item, by its score: green from 85, gold from 70, red below.
    static func speech(score: Double, seed: Int, retry: (@MainActor () -> Void)?, onContinue: @escaping @MainActor () -> Void) -> LessonFooter {
        let tone: Tone = score >= 85 ? .good : score >= 70 ? .ok : .bad
        let title: String
        switch tone {
        case .good: title = score >= 95 ? "Perfect!" : cheers[seed % cheers.count]
        case .ok: title = "Almost there!"
        case .bad: title = "Good try!"
        }
        return LessonFooter(
            tone: tone,
            title: title,
            detail: "\(Int(score.rounded())) points" + (retry != nil && tone != .good ? " · another try costs \(Int(retryPenalty))" : ""),
            primary: Action(title: "Continue", run: onContinue),
            secondary: retry.map { Action(title: "Try again", systemImage: "arrow.counterclockwise", run: $0) },
            icon: tone == .bad ? "hand.thumbsup.fill" : nil
        )
    }
}

struct FeedbackFooterView: View {
    let footer: LessonFooter

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: footer.icon ?? icon)
                    .font(.system(size: 22, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(color))
                    .popIn()
                VStack(alignment: .leading, spacing: 2) {
                    Text(footer.title)
                        .font(.system(.title2, design: .rounded).weight(.black))
                        .foregroundStyle(dark)
                    if let detail = footer.detail {
                        Text(detail).font(.subheadline.weight(.semibold)).foregroundStyle(dark.opacity(0.9))
                    }
                }
                Spacer(minLength: 0)
            }
            HStack(spacing: 12) {
                if let secondary = footer.secondary {
                    BigButton(title: secondary.title, color: dark, systemImage: secondary.systemImage, secondary: true) { secondary.run() }
                }
                BigButton(title: footer.primary.title, color: color) { footer.primary.run() }
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 16)
        .padding(.bottom, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(soft.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(color.opacity(0.35)).frame(height: 2) }
        .sensoryFeedback(footer.tone == .good ? .success : footer.tone == .ok ? .warning : .error, trigger: footer.id)
    }

    private var icon: String {
        switch footer.tone {
        case .good: return "checkmark"
        case .ok: return "sparkles"
        case .bad: return "xmark"
        }
    }

    private var color: Color {
        switch footer.tone {
        case .good: return Theme.good
        case .ok: return Theme.gold
        case .bad: return Theme.bad
        }
    }

    private var dark: Color {
        switch footer.tone {
        case .good: return Theme.goodDark
        case .ok: return Theme.goldDark
        case .bad: return Theme.badDark
        }
    }

    private var soft: Color {
        switch footer.tone {
        case .good: return Theme.goodSoft
        case .ok: return Theme.goldSoft
        case .bad: return Theme.badSoft
        }
    }
}
