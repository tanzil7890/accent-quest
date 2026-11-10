import AccentQuestAPI
import SwiftUI

/// Hear one word of a minimal pair and pick which it was.
struct ListenItemView: View {
    let item: S.LessonItem
    let ex: S.ListenExercise
    let done: (ItemResult) -> Void
    @Environment(AppSession.self) private var session
    @State private var picked: Int?

    private var target: Int { min(max(Int(item.target ?? 0), 0), ex.pair.count - 1) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Which word do you hear?").font(.title2.bold())
            ModelButtons(text: ex.pair[target], autoPlay: "normal")
            ForEach(ex.pair.indices, id: \.self) { i in
                ChoiceButton(text: ex.pair[i], state: state(i)) { if picked == nil { picked = i } }
            }
            if let picked {
                Feedback(correct: picked == target, text: picked == target ? "Right — “\(ex.pair[target])”." : "That was “\(ex.pair[target])”.")
                BigButton(title: "Continue", color: picked == target ? Theme.good : Theme.bad) {
                    done(.answered(ex.id, correct: picked == target, note: "heard “\(ex.pair[target])” as “\(ex.pair[picked])”"))
                }
            }
        }
    }

    private func state(_ i: Int) -> ChoiceButton.State {
        guard let picked else { return .idle }
        if i == target { return .right }
        return i == picked ? .wrong : .idle
    }
}

/// A multiple-choice question.
struct ChoiceItemView: View {
    let ex: S.ChoiceExercise
    let done: (ItemResult) -> Void
    @State private var picked: Int?

    private var answer: Int { Int(ex.answer) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text(ex.question).font(.title2.bold())
            if let audio = ex.audioText { ModelButtons(text: audio) }
            ForEach(ex.options.indices, id: \.self) { i in
                ChoiceButton(text: ex.options[i], state: picked == nil ? .idle : i == answer ? .right : i == picked ? .wrong : .idle) {
                    if picked == nil { picked = i }
                }
            }
            if let picked {
                Feedback(correct: picked == answer, text: ex.explain)
                BigButton(title: "Continue", color: picked == answer ? Theme.good : Theme.bad) {
                    done(.answered(ex.id, correct: picked == answer, note: "chose “\(ex.options[picked])”"))
                }
            }
        }
    }
}

/// Hear a word and tap its stressed syllable.
struct StressItemView: View {
    let ex: S.StressExercise
    let done: (ItemResult) -> Void
    @State private var picked: Int?

    private var stressed: Int { Int(ex.stressed) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Tap the stressed syllable").font(.title2.bold())
            if let label = ex.label { Text(label).foregroundStyle(.secondary) }
            ModelButtons(text: ex.audioText ?? ex.word, autoPlay: "normal")
            HStack(spacing: 8) {
                ForEach(ex.syllables.indices, id: \.self) { i in
                    Button {
                        if picked == nil { picked = i }
                    } label: {
                        Text(ex.syllables[i])
                            .font(.title2.bold())
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 16)
                            .background(color(i).opacity(0.15), in: RoundedRectangle(cornerRadius: 14))
                            .foregroundStyle(color(i))
                    }
                    .buttonStyle(.plain)
                }
            }
            if let picked {
                Feedback(correct: picked == stressed, text: "The stress is on “\(ex.syllables[stressed].uppercased())”.")
                BigButton(title: "Continue", color: picked == stressed ? Theme.good : Theme.bad) {
                    done(.answered(ex.id, correct: picked == stressed, note: "stressed “\(ex.syllables[picked])” in “\(ex.word)”"))
                }
            }
        }
    }

    private func color(_ i: Int) -> Color {
        guard let picked else { return Theme.brand }
        return i == stressed ? Theme.good : i == picked ? Theme.bad : .secondary
    }
}

/// Three words: find the one with a different sound.
struct OddItemView: View {
    let ex: S.OddExercise
    let done: (ItemResult) -> Void
    @Environment(AppSession.self) private var session
    @State private var picked: Int?

    private var answer: Int { Int(ex.answer) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Which one has a different sound?").font(.title2.bold())
            Text("Tap 🔊 to hear each word, then pick the odd one out.").font(.subheadline).foregroundStyle(.secondary)
            ForEach(ex.words.indices, id: \.self) { i in
                HStack(spacing: 10) {
                    Button {
                        Task { await session.voice.play(ex.words[i], backend: session.backend) }
                    } label: {
                        Image(systemName: "speaker.wave.2.fill").font(.title3).frame(width: 48, height: 48)
                            .background(Theme.brand.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(Theme.brand)
                    ChoiceButton(text: ex.words[i], state: picked == nil ? .idle : i == answer ? .right : i == picked ? .wrong : .idle) {
                        if picked == nil { picked = i }
                    }
                }
            }
            if let picked {
                Feedback(correct: picked == answer, text: ex.explain)
                BigButton(title: "Continue", color: picked == answer ? Theme.good : Theme.bad) {
                    done(.answered(ex.id, correct: picked == answer, note: "picked “\(ex.words[picked])” instead of “\(ex.words[answer])” as the odd one out"))
                }
            }
        }
    }
}

struct ChoiceButton: View {
    enum State { case idle, right, wrong }
    let text: String
    let state: State
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack {
                Text(text).font(.title3.weight(.semibold)).multilineTextAlignment(.leading)
                Spacer()
                if state == .right { Image(systemName: "checkmark.circle.fill") }
                if state == .wrong { Image(systemName: "xmark.circle.fill") }
            }
            .padding(16)
            .frame(maxWidth: .infinity)
            .background(color.opacity(state == .idle ? 0.06 : 0.15), in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(color.opacity(0.4), lineWidth: 2))
            .foregroundStyle(state == .idle ? Color.primary : color)
        }
        .buttonStyle(.plain)
    }

    private var color: Color {
        switch state {
        case .idle: return .secondary
        case .right: return Theme.good
        case .wrong: return Theme.bad
        }
    }
}

struct Feedback: View {
    let correct: Bool
    let text: String

    var body: some View {
        Label(text, systemImage: correct ? "checkmark.seal.fill" : "info.circle.fill")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(correct ? Theme.good : Theme.bad)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background((correct ? Theme.good : Theme.bad).opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
    }
}
