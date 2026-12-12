import AVFAudio
import SafariServices
import SwiftUI
import UIKit

/// T-494：看方案时（内置 Safari 打开方案页）侧边竖录音胶囊。
/// 画在 Safari 上面的一层透明窗口里，只有键本身接触摸，页面一点不挡；Safari 的 ✕／≡／‹／分享…一个键都不压。
/// 录音走现有「录完直接发」通道（`BoardAPI.sendPhoneVoice`，和手表、锁屏录音同一个接口），带 collabRef 挂在这张方案卡上；
/// 不做「回完自动开下一张」。胶囊本体用素材库 `KitVoiceCapsuleV`（ui.input-bar.voice 的竖排参数）。
@MainActor
final class PlanVoiceModel: ObservableObject {
    enum Phase: Equatable { case idle, recording, sending, failed, sent, denied }
    @Published private(set) var phase: Phase = .idle
    @Published private(set) var levels: [Float] = []
    @Published private(set) var seconds: TimeInterval = 0
    let card: String
    private var recorder: AVAudioRecorder?
    private var meter: Timer?
    private var url: URL?
    private var conv: String?
    private var take = UUID().uuidString
    private var resetTask: Task<Void, Never>?
    private static let dir = FileManager.default.temporaryDirectory.appendingPathComponent("t494-takes", isDirectory: true)

    init(card: String) {
        self.card = card
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
    }

    var recordingNow: Bool { phase == .recording || phase == .sending || phase == .failed }

    func start() {
        guard phase == .idle || phase == .denied, !T114PhoneVoice.shared.hasTake else { return }
        resetTask?.cancel()
        Task { @MainActor in
            switch AVAudioApplication.shared.recordPermission {
            case .granted: break
            case .undetermined: if !(await AVAudioApplication.requestRecordPermission()) { return flash(.denied) }
            default: return flash(.denied)
            }
            do { try begin() } catch { flash(.denied) }
        }
    }

    private func begin() throws {
        try? FileManager.default.createDirectory(at: Self.dir, withIntermediateDirectories: true)
        take = UUID().uuidString
        let file = Self.dir.appendingPathComponent(take + ".m4a")
        let audio = AVAudioSession.sharedInstance()
        try audio.setCategory(.record); try audio.setActive(true)
        let rec = try AVAudioRecorder(url: file, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32000])
        rec.isMeteringEnabled = true
        guard rec.record(forDuration: 300) else { throw CocoaError(.fileWriteUnknown) }
        recorder = rec; url = file; levels = []; seconds = 0; phase = .recording
        meter = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        // 先把要发去的会话问好；发的时候再用，问不到就在发的时候重问。
        Task { @MainActor in if case let .success(b) = await BoardAPI.get("/api/collab/watch"), let c = b["conv"] as? String, !c.isEmpty { conv = c } }
    }

    private func tick() {
        guard let rec = recorder else { return }
        if rec.isRecording {
            rec.updateMeters()
            // -50dB 以下当没声音；0dB＝最响。线性化成 0…1。
            let p = max(-50, rec.averagePower(forChannel: 0))
            levels.append(Float(pow(10, p / 20)).squareRoot().clamped(0, 1))
            if levels.count > 120 { levels.removeFirst(levels.count - 120) }
            seconds = rec.currentTime
        }
    }

    func discard() {
        guard recordingNow else { return }
        close()
        phase = .idle
    }

    func send() {
        guard phase == .recording || phase == .failed, let file = url else { return }
        if phase == .recording { seconds = max(seconds, recorder?.currentTime ?? seconds) }
        meter?.invalidate(); meter = nil
        recorder?.stop()
        phase = .sending
        let id = take
        Task { @MainActor in
            guard let ms = Self.duration(file), ms >= 300, let bytes = try? Data(contentsOf: file), !bytes.isEmpty else {
                // 太短（不到 0.3 秒）：当点错了，丢掉回到录音键。
                close(); phase = .idle; return
            }
            if conv == nil, case let .success(b) = await BoardAPI.get("/api/collab/watch"), let c = b["conv"] as? String, !c.isEmpty { conv = c }
            guard let conv, await BoardAPI.sendPhoneVoice(bytes, duration: ms, conv: conv, id: id, annotationCard: card) else {
                phase = .failed; return    // 没发出去：录音还在，可再点发送重发，或删除
            }
            close()
            flash(.sent)
        }
    }

    /// 发出后键上打对勾、1.5 秒变回录音键；没权限时红斜杠 1.5 秒。
    private func flash(_ p: Phase) {
        phase = p
        resetTask?.cancel()
        resetTask = Task { @MainActor in
            try? await Task.sleep(for: .seconds(1.5))
            if !Task.isCancelled, phase == p { phase = .idle }
        }
    }

    /// 面板收起（Safari 关了）：没发的录音丢掉，不替人发。
    func teardown() {
        resetTask?.cancel()
        if recorder != nil || url != nil { close() }
        phase = .idle
        NotificationCenter.default.removeObserver(self)
    }

    private func close() {
        meter?.invalidate(); meter = nil
        recorder?.stop(); recorder = nil
        if let url { try? FileManager.default.removeItem(at: url) }
        url = nil; levels = []; seconds = 0
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    @objc private func interrupted(_ n: Notification) {
        guard (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt) == AVAudioSession.InterruptionType.began.rawValue else { return }
        Task { @MainActor in
            // 来电等打断：录到的不替人发，丢掉回到录音键。
            if recordingNow, phase != .sending { discard() }
        }
    }

    private static func duration(_ url: URL) -> Int? {
        guard let p = try? AVAudioPlayer(contentsOf: url) else { return nil }
        return min(300000, Int((p.duration * 1000).rounded()))
    }
}

private extension Float {
    func clamped(_ lo: Float, _ hi: Float) -> Float { Swift.min(hi, Swift.max(lo, self)) }
}

/// 键和胶囊放哪（点，窗口坐标）。数是在 Duo 外屏（竖轴）和手机上量 SFSafariViewController 自带键得来的，
/// 见 PlanRailLayout.measured。竖轴上：放在 ≡ 和 ‹ 之间的空档；没有竖轴（手机、iPad）：右边缘、Safari 底栏上面。
struct PlanRailLayout {
    var size: CGSize
    var safe: UIEdgeInsets

    static let button: CGFloat = 48          // 平时的录音键＝Safari 竖轴上一颗键的大小
    static let capsuleH: CGFloat = 130       // 录音时胶囊高（空档约 146，上下各留约 8）
    static let edge: CGFloat = 8

    /// 竖轴在哪一侧（系统在屏幕一侧画的一列，安全区 ≥40）；没有＝nil。
    var axisSide: HorizontalAlignment? {
        if safe.right >= 40 { return .trailing }
        if safe.left >= 40 { return .leading }
        return nil
    }

    /// 空档（≡ 下沿到 ‹ 上沿）的上下界。
    var gap: (top: CGFloat, bottom: CGFloat) {
        if axisSide != nil {
            // Safari 竖轴：上面 ✕、≡ 贴顶排，‹ 和下面一组分享／刷新／用 Safari 打开贴底排。
            return (Self.measured.menuBottomFromTop, size.height - Self.measured.backTopFromBottom)
        }
        // 没有竖轴：右边缘、底栏上面，向上展开 130。
        let bottom = size.height - safe.bottom - Self.measured.phoneBarHeight - Self.edge
        return (bottom - Self.capsuleH, bottom)
    }

    /// 键／胶囊的中心 x。
    var cx: CGFloat {
        switch axisSide {
        case .trailing?: return size.width - Self.measured.axisCenterFromEdge
        case .leading?: return Self.measured.axisCenterFromEdge
        default: return size.width - Self.edge - Self.button / 2
        }
    }

    /// 中心 y：平时键在空档正中（竖轴）／贴底栏上沿（手机）；录音时胶囊占满空档（上下各留一点）。
    func centerY(recording: Bool) -> CGFloat {
        let g = gap
        if axisSide != nil { return (g.top + g.bottom) / 2 }
        return recording ? (g.top + g.bottom) / 2 : g.bottom - Self.button / 2
    }

    func capsuleHeight() -> CGFloat {
        let g = gap
        return axisSide != nil ? min(Self.capsuleH, max(Self.button, g.bottom - g.top - 2 * Self.edge)) : Self.capsuleH
    }

    /// 实测值（点）。Duo 外屏 466×678：≡ 下沿 y=282、‹ 上沿离窗口底 251、键中心离右缘 48（12-11 外屏截图像素量得）；手机：Safari 底栏高。
    enum measured {
        static var menuBottomFromTop: CGFloat = 282
        static var backTopFromBottom: CGFloat = 251
        static var axisCenterFromEdge: CGFloat = 48
        static var phoneBarHeight: CGFloat = 50
    }
}

struct PlanRailView: View {
    @ObservedObject var model: PlanVoiceModel
    @ObservedObject var env: PlanRailEnv

    var body: some View {
        let L = PlanRailLayout(size: env.size, safe: env.safe)
        let recording = model.recordingNow
        let h = recording ? L.capsuleHeight() : PlanRailLayout.button
        ZStack {
            if recording {
                KitVoiceCapsuleV(levels: model.levels, seconds: model.seconds,
                                 width: PlanRailLayout.button, button: 30, gap: 3,
                                 tint: Color(uiColor: .systemRed), sendTint: model.phase == .failed ? Color(uiColor: .systemRed) : Color.accentColor,
                                 deleteLabel: BoardWords.t("删除录音", "録音を削除", "Delete recording"),
                                 sendLabel: BoardWords.t("发送", "送信", "Send"),
                                 onDelete: { model.discard() }, onSend: { model.send() })
                    .disabled(model.phase == .sending)
                    .opacity(model.phase == .sending ? 0.6 : 1)
                    .transition(.opacity)
            } else {
                Button { model.start() } label: {
                    Image(systemName: icon).font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(model.phase == .sent ? Color.green : model.phase == .denied ? Color(uiColor: .systemRed) : Color.primary)
                        .frame(width: PlanRailLayout.button, height: PlanRailLayout.button)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: Circle())
                .accessibilityLabel(model.phase == .sent ? BoardWords.t("已发到卡上", "カードに送信しました", "Sent to the card") : BoardWords.t("边看边说", "見ながら話す", "Speak while viewing"))
                .transition(.opacity)
            }
        }
        .frame(width: PlanRailLayout.button, height: h)
        .position(x: L.cx, y: L.centerY(recording: recording))
        .animation(.easeInOut(duration: 0.18), value: recording)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // 布局数（PlanRailLayout）和命中区（railFrame）都是整窗坐标；不铺满安全区的话 .position 的原点会被安全区顶／左边缩进，
        // 键画在命中区下方（iPad 竖屏状态栏 32pt）：点键落在命中区外，被漏给 Safari，胶囊打不开（T-494 返修）。
        .ignoresSafeArea()
    }

    private var icon: String {
        switch model.phase { case .sent: "checkmark"; case .denied: "mic.slash.fill"; default: "mic.fill" }
    }
}

@MainActor final class PlanRailEnv: ObservableObject {
    @Published var size: CGSize = .zero
    @Published var safe: UIEdgeInsets = .zero
}

private final class PassthroughWindow: UIWindow {
    /// 键／胶囊现在占的区域（窗口坐标）。SwiftUI 的承载视图命中键时返回的就是它自己，
    /// 所以不能一概把「命中根视图」当空白放过去（否则点键的触摸漏给下面的 Safari，键点不动）。
    var railFrame: () -> CGRect = { .zero }
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let v = super.hitTest(point, with: event)
        guard v === rootViewController?.view else { return v }
        return railFrame().contains(point) ? v : nil   // 空白处的触摸交给下面的 Safari
    }
}

private final class RailHost: UIHostingController<PlanRailView> {
    let env: PlanRailEnv
    init(model: PlanVoiceModel, env: PlanRailEnv) {
        self.env = env
        super.init(rootView: PlanRailView(model: model, env: env))
        view.backgroundColor = .clear
    }
    @MainActor required dynamic init?(coder: NSCoder) { fatalError() }
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let main = (view.window?.windowScene?.windows.first { !($0 is PassthroughWindow) })
        // 只在真变了时才写：@Published 每写一次都会让 SwiftUI 重排、又回到这里，写同样的值也会死循环。
        let sz = view.bounds.size, sf = main?.safeAreaInsets ?? view.window?.safeAreaInsets ?? .zero
        if env.size != sz { env.size = sz }
        if env.safe != sf { env.safe = sf }
    }
}

/// 一次「看方案」：Safari 弹出时挂上，Safari 关了就撤掉。
@MainActor
final class PlanVoiceRail: NSObject, SFSafariViewControllerDelegate {
    private static var current: PlanVoiceRail?
    private let model: PlanVoiceModel
    private var window: UIWindow?
    private weak var safari: SFSafariViewController?
    private var watch: Timer?
    private init(model: PlanVoiceModel) { self.model = model; super.init() }

    static func attach(to safari: SFSafariViewController, card: String) {
        current?.detach()
        guard let scene = safari.presentingViewController?.view.window?.windowScene
                ?? UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else { return }
        let r = PlanVoiceRail(model: PlanVoiceModel(card: card))
        r.safari = safari
        safari.delegate = r
        let env = PlanRailEnv()
        let w = PassthroughWindow(windowScene: scene)
        w.windowLevel = .normal + 10
        w.backgroundColor = .clear
        w.rootViewController = RailHost(model: r.model, env: env)
        w.railFrame = { [weak model = r.model, weak env] in
            guard let model, let env else { return .zero }
            let L = PlanRailLayout(size: env.size, safe: env.safe)
            let rec = model.recordingNow
            let h = rec ? L.capsuleHeight() : PlanRailLayout.button
            let pad: CGFloat = 4
            return CGRect(x: L.cx - PlanRailLayout.button / 2 - pad, y: L.centerY(recording: rec) - h / 2 - pad,
                          width: PlanRailLayout.button + 2 * pad, height: h + 2 * pad)
        }
        w.isHidden = false
        r.window = w
        // 下拉关闭、点 ✕ 都会走 didFinish；再用定时检查兜底（Safari 被别的流程收掉时也撤）。
        r.watch = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak r] _ in
            MainActor.assumeIsolated { if let s = r?.safari, s.presentingViewController == nil, !s.isBeingPresented { r?.detach() } }
        }
        current = r
    }

    nonisolated func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
        Task { @MainActor in self.detach() }
    }

    private func detach() {
        watch?.invalidate(); watch = nil
        model.teardown()
        window?.isHidden = true; window?.rootViewController = nil; window = nil
        if Self.current === self { Self.current = nil }
    }
}
