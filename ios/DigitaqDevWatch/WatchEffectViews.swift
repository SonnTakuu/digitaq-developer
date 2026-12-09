import SwiftUI

extension WatchChatEffect {
    var title: String {
        switch self {
        case .slam: Words.t("重击", "叩きつける", "Slam")
        case .loud: Words.t("大声", "大きく", "Loud")
        case .gentle: Words.t("轻柔", "優しく", "Gentle")
        case .invisible: Words.t("隐形墨水", "見えないインク", "Invisible ink")
        case .echo: Words.t("回声", "エコー", "Echo")
        case .spotlight: Words.t("聚光灯", "スポットライト", "Spotlight")
        case .balloons: Words.t("气球", "風船", "Balloons")
        case .confetti: Words.t("彩纸", "紙吹雪", "Confetti")
        case .love: Words.t("爱心", "ハート", "Love")
        case .lasers: Words.t("激光", "レーザー", "Lasers")
        case .fireworks: Words.t("烟花", "花火", "Fireworks")
        case .celebration: Words.t("庆祝", "お祝い", "Celebration")
        }
    }
}

struct WatchEffectRun: Identifiable {
    let id = UUID(), start = Date()
    let effect: WatchChatEffect, sample: String
}

struct WatchEffectChooser: View {
    let audio: Bool, sample: String
    @Binding var selection: WatchChatEffect?
    @State private var open = false
    var body: some View {
        Button { open = true } label: { Label(selection?.title ?? Words.t("带效果发送", "エフェクトを選択", "Choose effect"), systemImage: "sparkles") }
            .sheet(isPresented: $open) {
                NavigationStack { WatchEffectPreview(audio: audio, sample: sample, choice: selection) { selection = $0; open = false } }
            }
    }
}

private struct WatchEffectPreview: View {
    let audio: Bool, sample: String
    @State var choice: WatchChatEffect?
    let choose: (WatchChatEffect?) -> Void
    @State private var run: WatchEffectRun?
    @State private var revealed = false
    var body: some View {
        ScrollView {
            VStack {
                Picker(Words.t("效果", "エフェクト", "Effect"), selection: $choice) {
                    Text(Words.t("无效果", "なし", "None")).tag(nil as WatchChatEffect?)
                    Section(Words.t("气泡", "吹き出し", "Bubble")) {
                        ForEach(WatchChatEffect.allCases.filter { $0.kind == "bubble" }, id: \.self) { Text($0.title).tag(Optional($0)) }
                    }
                    Section(Words.t("全屏", "スクリーン", "Screen")) {
                        ForEach(WatchChatEffect.allCases.filter { $0.kind == "screen" }, id: \.self) { Text($0.title).tag(Optional($0)) }
                    }
                }.pickerStyle(.navigationLink)
                if choice == .invisible && !revealed { InkCover(run: run) { revealed = true } }
                else { Label(sample, systemImage: audio ? "waveform" : "text.bubble").lineLimit(3).modifier(BubbleRun(run: run)) }
                if choice != nil { Button(Words.t("预览效果", "プレビュー", "Preview effect")) { preview() } }
                Button(Words.t("选用", "適用", "Use selection")) { choose(choice) }
            }
        }.overlay { ScreenRun(run: run) }.onAppear { preview() }.onChange(of: choice) { preview() }
        .task(id: run?.id) { guard run != nil else { return }; do { try await Task.sleep(for: .seconds(2)); run = nil } catch {} }
    }
    func preview() { revealed = false; run = choice.map { .init(effect: $0, sample: sample) } }
}
private struct InkCover: View {
    let run: WatchEffectRun?, reveal: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduce
    var body: some View {
        Button(action: reveal) {
            Text(Words.t("轻点揭开", "タップして表示", "Tap to reveal"))
                .padding(5).frame(maxWidth: .infinity)
                .background {
                    TimelineView(.animation(minimumInterval: 1/24, paused: reduce || run == nil)) { clock in
                        Canvas { ctx, size in
                            let t = reduce ? 0 : clock.date.timeIntervalSince(run?.start ?? clock.date)
                            for i in 0..<80 {
                                let n = Double(i), x = size.width * Double(i*71%101)/100, y = size.height * Double(i*29%97)/96
                                ctx.fill(Path(ellipseIn: CGRect(x: x+sin(t*3+n)*2, y: y+cos(t*3+n)*2, width: 2, height: 2)), with: .color(.secondary.opacity(0.65)))
                            }
                        }.accessibilityHidden(true)
                    }
                }
        }
    }
}

struct WatchEffectMessage<BodyContent: View>: View {
    let effect: WatchChatEffect, key: String, mine: Bool, autoplay: Bool?, sample: String
    let screen: (WatchEffectRun) -> Void
    @ViewBuilder let content: () -> BodyContent
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var visible = false
    @State private var revealed = false
    @State private var run: WatchEffectRun?
    var body: some View {
        VStack(alignment: .leading) {
            if effect == .invisible && !revealed { InkCover(run: run) { revealed = true } }
            else { VStack(alignment: .leading) { content() }.modifier(BubbleRun(run: run)) }
            Button { play() } label: { Label(effect.title, systemImage: "arrow.clockwise").font(.footnote) }
                .accessibilityLabel(Words.t("重放", "再生", "Replay") + ": " + effect.title)
        }.onScrollVisibilityChange(threshold: 0.6) { visible = $0; considerAuto() }
        .onChange(of: autoplay) { considerAuto() }
        .task(id: run?.id) { guard run != nil else { return }; do { try await Task.sleep(for: .seconds(2)); run = nil } catch {} }
    }
    private func play() {
        revealed = false
        let next = WatchEffectRun(effect: effect, sample: sample)
        if effect.kind == "screen" { screen(next) } else { run = next }
    }
    private func considerAuto() {
        guard visible, let autoplay else { return }
        let defaults = UserDefaults.standard, storage = "watch.chat.playedEffects"
        var played = defaults.stringArray(forKey: storage) ?? []
        guard !played.contains(key) else { return }; played.append(key); defaults.set(Array(played.suffix(400)), forKey: storage)
        if autoplay && !reduce && !mine { play() }
    }
}

private struct BubbleRun: ViewModifier {
    let run: WatchEffectRun?
    @Environment(\.accessibilityReduceMotion) var reduce
    func body(content: Content) -> some View {
        // Keep the subtree alive during playback (it may own a transcript or audio controls).
        TimelineView(.animation(minimumInterval: 1/30, paused: reduce || run == nil || run?.effect.kind != "bubble")) { clock in
            let p = min(1, max(0, clock.date.timeIntervalSince(run?.start ?? clock.date)))
            let wave = reduce ? 0 : sin(.pi * p)
            let fx = run?.effect
            content.scaleEffect(fx == .slam ? 1 + 0.28 * wave : fx == .loud ? 1 + 0.19 * abs(sin(3 * .pi * p)) * wave : fx == .gentle ? 1 - 0.15 * wave : 1)
                .offset(y: fx == .slam ? -12 * wave * (1-p) : 0)
                .opacity(fx == .gentle ? 1 - 0.45 * wave : 1)
                .overlay { if reduce && run != nil { RoundedRectangle(cornerRadius: 8).stroke(Color.accentColor).allowsHitTesting(false) } }
        }
    }
}

struct ScreenRun: View {
    let run: WatchEffectRun?
    @Environment(\.accessibilityReduceMotion) var reduce
    var body: some View {
        if let run, run.effect.kind == "screen" {
            TimelineView(.animation(minimumInterval: 1/30, paused: reduce)) { clock in
                let p = reduce ? 0.44 : min(1, max(0, clock.date.timeIntervalSince(run.start)/2))
                Canvas { ctx, size in
                    let w = size.width, h = size.height
                    let colors: [Color] = [.pink, .orange, .cyan, .purple, .green]
                    ctx.opacity = reduce ? 0.8 : min(1, (1-p)*5)
                    for i in 0..<22 {
                        let n = Double(i), x = Double((i*37+13)%101)/100, y = Double((i*29+7)%101)/100
                        let color = colors[i % colors.count]
                        switch run.effect {
                        case .echo where i < 8:
                            ctx.draw(Text(String(run.sample.prefix(12))).font(.caption.bold()).foregroundStyle(color), at: CGPoint(x: w*(0.5+(x-0.5)*p*1.8), y: h*(0.5+(y-0.5)*p*1.8)))
                        case .spotlight where i == 0:
                            let center = CGPoint(x: w*(0.2+0.6*p), y: h*0.5)
                            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .radialGradient(Gradient(colors: [.yellow.opacity(0.3), .black.opacity(0.65)]), center: center, startRadius: 3, endRadius: w*0.46))
                        case .balloons, .love:
                            let symbol = run.effect == .love ? "❤️" : "🎈"
                            ctx.draw(Text(symbol).font(.system(size: 12+x*10)), at: CGPoint(x: x*w+sin(n+p*4)*6, y: h*(1.3+y-p*2.4)))
                        case .confetti:
                            ctx.fill(Path(CGRect(x: w*x+sin(n+p*5)*7, y: h*(y-1+p*2), width: 4, height: 6)), with: .color(color))
                        case .lasers where i < 7:
                            var line = Path(); line.move(to: CGPoint(x: x*w, y: h)); line.addLine(to: CGPoint(x: w*(0.5+sin(n+4*p)), y: 0)); ctx.stroke(line, with: .color(color), lineWidth: 2)
                        case .fireworks:
                            let a = n*2.4, radius = p*w*(0.2+y*0.5)
                            ctx.fill(Path(ellipseIn: CGRect(x: w*(i.isMultiple(of: 2) ? 0.3 : 0.7)+cos(a)*radius, y: h*0.45+sin(a)*radius, width: 4, height: 4)), with: .color(color))
                        case .celebration:
                            ctx.draw(Text("✦").foregroundStyle(.yellow).font(.system(size: 8+10*abs(sin(p*5+n)))), at: CGPoint(x: w*x, y: h*(y+0.2-p*0.4)))
                        default: break
                        }
                    }
                }
            }.allowsHitTesting(false).accessibilityHidden(true)
        }
    }
}
