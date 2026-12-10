// 素材库样例（原生版）：用真的 SwiftUI 控件和共用组件画，不是网页样例的截图。
// 只做有对应原生控件的这些编号；没有的条目在详情里写「没有原生样例」，与网页「只列文字的条目」同一处理。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

enum KitSamples {
    static let ids: Set<String> = ["token.shape", "token.glass", "ui.sheet", "ui.round-button", "ui.capsule", "ui.capsule-group", "ui.card", "ui.alert",
                                   "ui.switch", "ui.slider", "ui.badge", "ui.progress", "ui.loading", "ui.divider", "ui.search-capsule", "ui.segment",
                                   "ui.list-row", "ui.avatar", "ui.text", "ui.icon", "ui.placeholder-block"]
    static func has(_ id: String) -> Bool { ids.contains(id) }
}

struct KitSampleView: View {
    let id: String
    @State private var on = true
    @State private var level = 0.4
    @State private var pick = 0
    @State private var query = ""

    var body: some View {
        switch id {
        case "token.shape":
            HStack(spacing: 8) {
                ForEach([("card", KitShape.card), ("menu", KitShape.menu), ("sheet", KitShape.sheet), ("alert", KitShape.alert)], id: \.0) { n, r in
                    VStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: r, style: .continuous).fill(.clear).frame(width: 46, height: 46)
                            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: r, style: .continuous))
                        Text("\(Int(r))").font(.caption2.monospacedDigit())
                    }
                }
            }
        case "token.glass":
            HStack(spacing: 10) {
                VStack(alignment: .leading) { Text("Glass").font(.subheadline.bold()); Text("Material").font(.caption2).foregroundStyle(.secondary) }
                    .padding(12).kitPanel()
                round("magnifyingglass")
                KitCapsule("Filter") {}
            }
        case "ui.round-button":
            HStack(spacing: KitChrome.gapInGroup) { round("magnifyingglass"); round("plus"); round("gearshape") }
        case "ui.capsule":
            HStack { KitCapsule("Filter") {}; KitCapsule("Add", icon: "plus") {} }
        case "ui.capsule-group":
            GlassEffectContainer {
                HStack(spacing: KitChrome.gapInGroup) { ForEach(["A", "B", "C"], id: \.self) { KitCapsule($0) {} } }
            }
        case "ui.card":
            VStack(alignment: .leading, spacing: 4) { Text("Card").font(.subheadline.bold()); Text("22 pt").font(.caption).foregroundStyle(.secondary) }
                .padding(14).frame(minWidth: 130, alignment: .leading).kitPanel(radius: KitShape.card)
        case "ui.sheet":
            VStack(alignment: .leading, spacing: 8) {
                HStack { Text("Sheet").font(.subheadline.bold()); Spacer(); round("xmark") }
                Toggle("Row", isOn: $on).font(.caption)
            }
            .padding(12).frame(width: 190).kitPanel(radius: KitShape.sheet)
        case "ui.alert":
            VStack(spacing: 8) { Text("Alert").font(.subheadline.bold()); HStack { KitCapsule("Cancel") {}; KitCapsule("OK") {} } }
                .padding(14).kitPanel(radius: KitShape.alert)
        case "ui.switch": Toggle("", isOn: $on).labelsHidden()
        case "ui.slider": Slider(value: $level).frame(width: 150)
        case "ui.badge": HStack { KitCountBadge(3); KitCountBadge(42) }
        case "ui.progress": KitMeter(name: "Usage", icon: "bolt.fill", value: 62, color: DigitaqChatKit.KitColor.accentInk).frame(width: 190)
        case "ui.loading": ProgressView()
        case "ui.divider": Divider().frame(width: 150)
        case "ui.search-capsule":
            HStack(spacing: 6) { Image(systemName: "magnifyingglass").foregroundStyle(.secondary); TextField("Search", text: $query) }
                .padding(.horizontal, 14).frame(width: 190, height: KitChrome.capsuleHeight)
                .glassEffect(.regular, in: Capsule())
        case "ui.segment":
            Picker("", selection: $pick) { Text("A").tag(0); Text("B").tag(1) }.pickerStyle(.segmented).frame(width: 150)
        case "ui.list-row":
            HStack { Text("Row"); Spacer(); Text("Value").foregroundStyle(.secondary); Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary) }
                .font(.subheadline).padding(.horizontal, 14).frame(width: 200, height: 44).kitPanel(radius: KitShape.card)
        case "ui.avatar":
            Text("A").font(.headline).foregroundStyle(.white).frame(width: 44, height: 44).background(Circle().fill(Color(uiColor: DigitaqChatKit.KitColor.av2a)))
        case "ui.text": VStack(alignment: .leading) { Text("Title").font(.headline); Text("Body text").font(.subheadline); Text("Caption").font(.caption).foregroundStyle(.secondary) }
        case "ui.icon": Image(systemName: "square.grid.2x2").font(.system(size: 28))
        case "ui.placeholder-block": RoundedRectangle(cornerRadius: KitShape.card, style: .continuous).fill(.quaternary).frame(width: 120, height: 60)
        default: EmptyView()
        }
    }

    private func round(_ symbol: String) -> some View {
        Button {} label: {
            Image(systemName: symbol).font(.system(size: KitChrome.buttonSymbolSize, weight: .medium))
                .frame(width: KitChrome.capsuleHeight, height: KitChrome.capsuleHeight)
        }
        .buttonStyle(.plain).glassEffect(.regular.interactive(), in: Circle())
    }
}

/// 样例舞台：彩色底（玻璃要有东西可透）。深色外观、禁用状态由详情的两个开关给。
struct KitStage: View {
    let id: String
    var dark = false
    var disabled = false
    var height: CGFloat? = nil
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(uiColor: DigitaqChatKit.KitColor.av2b).opacity(0.55), Color(uiColor: DigitaqChatKit.KitColor.av4a).opacity(0.5), Color(uiColor: DigitaqChatKit.KitColor.av1a).opacity(0.5)],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
            KitSampleView(id: id).disabled(disabled).scaleEffect(height == nil ? 1 : 0.8)
        }
        .frame(maxWidth: .infinity).frame(height: height ?? 180)
        .environment(\.colorScheme, dark ? .dark : .light)
        .clipShape(RoundedRectangle(cornerRadius: KitShape.card, style: .continuous))
    }
}
