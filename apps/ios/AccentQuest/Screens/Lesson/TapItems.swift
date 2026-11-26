import AccentQuestAPI
import SwiftUI

/// The big instruction at the top of an exercise.
struct ExerciseTitle: View {
    let text: String

    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(.system(.title2, design: .rounded).weight(.heavy))
            .foregroundStyle(Theme.ink)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Hear one word of a minimal pair and pick which it was.
struct ListenItemView: View {
    let item: S.LessonItem
    let ex: S.ListenExercise
    let done: (ItemResult) -> Void
    @Environment(LessonRun.self) private var run
    @State private var picked: Int?
    @State private var shakes = 0

    private var target: Int { min(max(Int(item.target ?? 0), 0), ex.pair.count - 1) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ExerciseTitle("Which word do you hear?")
            ModelButtons(text: ex.pair[target], autoPlay: "normal")
            VStack(spacing: 12) {
                ForEach(ex.pair.indices, id: \.self) { i in
                    ChoiceButton(text: ex.pair[i], state: state(i)) { pick(i) }
                }
            }
            .shake(shakes)
        }
    }

    private func pick(_ i: Int) {
        guard picked == nil else { return }
        picked = i
        let correct = i == target
        if !correct { shakes += 1 }
        run.footer = .answer(correct: correct, detail: correct ? "That was “\(ex.pair[target])”." : "You heard “\(ex.pair[target])”.", seed: run.index) {
            done(.answered(ex.id, correct: correct, note: "heard “\(ex.pair[target])” as “\(ex.pair[i])”"))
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
    @Environment(LessonRun.self) private var run
    @State private var picked: Int?
    @State private var shakes = 0

    private var answer: Int { Int(ex.answer) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ExerciseTitle(ex.question)
            if let audio = ex.audioText { ModelButtons(text: audio) }
            VStack(spacing: 12) {
                ForEach(ex.options.indices, id: \.self) { i in
                    ChoiceButton(text: ex.options[i], state: picked == nil ? .idle : i == answer ? .right : i == picked ? .wrong : .idle) { pick(i) }
                }
            }
            .shake(shakes)
        }
    }

    private func pick(_ i: Int) {
        guard picked == nil else { return }
        picked = i
        let correct = i == answer
        if !correct { shakes += 1 }
        run.footer = .answer(correct: correct, detail: ex.explain, seed: run.index) {
            done(.answered(ex.id, correct: correct, note: "chose “\(ex.options[i])”"))
        }
    }
}

/// Hear a word and tap its stressed syllable.
struct StressItemView: View {
    let ex: S.StressExercise
    let done: (ItemResult) -> Void
    @Environment(LessonRun.self) private var run
    @State private var picked: Int?
    @State private var shakes = 0

    private var stressed: Int { Int(ex.stressed) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ExerciseTitle("Tap the stressed syllable")
            if let label = ex.label { Text(label).foregroundStyle(Theme.muted) }
            ModelButtons(text: ex.audioText ?? ex.word, autoPlay: "normal")
            HStack(spacing: 8) {
                ForEach(ex.syllables.indices, id: \.self) { i in
                    Button { pick(i) } label: {
                        Text(ex.syllables[i])
                            .font(.system(.title2, design: .rounded).weight(.heavy))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 18)
                            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(border(i), lineWidth: 2))
                    }
                    .buttonStyle(ChunkyButtonStyle(color: face(i), shade: border(i), foreground: text(i), depth: 4))
                }
            }
            .shake(shakes)
        }
    }

    private func pick(_ i: Int) {
        guard picked == nil else { return }
        picked = i
        let correct = i == stressed
        if !correct { shakes += 1 }
        run.footer = .answer(correct: correct, detail: "The stress is on “\(ex.syllables[stressed].uppercased())”.", seed: run.index) {
            done(.answered(ex.id, correct: correct, note: "stressed “\(ex.syllables[i])” in “\(ex.word)”"))
        }
    }

    private func state(_ i: Int) -> ChoiceButton.State {
        guard let picked else { return .idle }
        return i == stressed ? .right : i == picked ? .wrong : .idle
    }

    private func face(_ i: Int) -> Color { ChoiceButton.face(state(i)) }
    private func border(_ i: Int) -> Color { ChoiceButton.border(state(i)) }
    private func text(_ i: Int) -> Color { state(i) == .idle ? Theme.brand : ChoiceButton.ink(state(i)) }
}

/// Three words: find the one with a different sound.
struct OddItemView: View {
    let ex: S.OddExercise
    let done: (ItemResult) -> Void
    @Environment(AppSession.self) private var session
    @Environment(LessonRun.self) private var run
    @State private var picked: Int?
    @State private var shakes = 0

    private var answer: Int { Int(ex.answer) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ExerciseTitle("Which one has a different sound?")
            Text("Tap 🔊 to hear each word, then pick the odd one out.").font(.subheadline).foregroundStyle(Theme.muted)
            VStack(spacing: 12) {
                ForEach(ex.words.indices, id: \.self) { i in
                    HStack(spacing: 10) {
                        Button {
                            Task { await session.voice.play(ex.words[i], backend: session.backend) }
                        } label: {
                            Image(systemName: "speaker.wave.2.fill")
                                .font(.title3.weight(.bold))
                                .frame(width: 54, height: 54)
                        }
                        .buttonStyle(ChunkyButtonStyle(color: Theme.brand, depth: 4))
                        .accessibilityLabel("Play “\(ex.words[i])”")
                        ChoiceButton(text: ex.words[i], state: picked == nil ? .idle : i == answer ? .right : i == picked ? .wrong : .idle) { pick(i) }
                    }
                }
            }
            .shake(shakes)
        }
    }

    private func pick(_ i: Int) {
        guard picked == nil else { return }
        picked = i
        let correct = i == answer
        if !correct { shakes += 1 }
        run.footer = .answer(correct: correct, detail: ex.explain, seed: run.index) {
            done(.answered(ex.id, correct: correct, note: "picked “\(ex.words[i])” instead of “\(ex.words[answer])” as the odd one out"))
        }
    }
}

/// A chunky answer button: green when it's the right one, red when it was the wrong pick.
struct ChoiceButton: View {
    enum State { case idle, right, wrong }
    let text: String
    let state: State
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack {
                Text(text)
                    .font(.system(.title3, design: .rounded).weight(.bold))
                    .multilineTextAlignment(.leading)
                Spacer()
                if state == .right { Image(systemName: "checkmark.circle.fill").font(.title3).transition(.scale) }
                if state == .wrong { Image(systemName: "xmark.circle.fill").font(.title3).transition(.scale) }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity)
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Self.border(state), lineWidth: 2))
        }
        .buttonStyle(ChunkyButtonStyle(color: Self.face(state), shade: Self.border(state), foreground: Self.ink(state), depth: 4))
        .animation(.spring(response: 0.3, dampingFraction: 0.6), value: state)
    }

    static func face(_ state: State) -> Color {
        switch state {
        case .idle: return Theme.surface
        case .right: return Theme.goodSoft
        case .wrong: return Theme.badSoft
        }
    }

    static func border(_ state: State) -> Color {
        switch state {
        case .idle: return Theme.line
        case .right: return Theme.good
        case .wrong: return Theme.bad
        }
    }

    static func ink(_ state: State) -> Color {
        switch state {
        case .idle: return Theme.ink
        case .right: return Theme.goodDark
        case .wrong: return Theme.badDark
        }
    }
}
