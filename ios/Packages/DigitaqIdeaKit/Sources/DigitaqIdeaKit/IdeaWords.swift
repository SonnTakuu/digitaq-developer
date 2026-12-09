import Foundation

/// The words of the idea capture, following the system's first preferred language (zh / ja / en, like the web's three languages).
public enum IdeaWords {
    public static var lang: String {
        let p = Locale.preferredLanguages.first ?? "zh"
        return p.hasPrefix("ja") ? "ja" : p.hasPrefix("en") ? "en" : "zh"
    }
    public static func t(_ zh: String, _ ja: String, _ en: String) -> String {
        switch lang { case "ja": return ja; case "en": return en; default: return zh }
    }
    public static func title(_ app: String) -> String { t("记灵感 · \(app)", "アイデアを記録 · \(app)", "Note an Idea · \(app)") }
    public static var close: String { t("关闭", "閉じる", "Close") }
    public static var record: String { t("录音", "録音", "Record") }
    public static var stop: String { t("停止录音", "録音を停止", "Stop Recording") }
    public static var recordHint: String { t("说完点红色键停止。", "話し終えたら赤いボタンで停止します。", "Tap the red button when you're done.") }
    public static var transcribing: String { t("正在转文字…", "文字に起こしています…", "Transcribing…") }
    public static var content: String { t("灵感内容", "アイデアの内容", "Idea") }
    public static var placeholder: String { t("写一句或者改一改", "ひとこと書くか、直してください", "Type or edit a line") }
    public static var project: String { t("挂到项目（可不挂）", "プロジェクトに付ける（任意）", "Attach to a Project (Optional)") }
    public static var cancel: String { t("取消", "キャンセル", "Cancel") }
    public static var save: String { t("存下", "保存", "Save") }
    public static func savedTo(_ app: String) -> String { t("已存进 \(app) 灵感", "\(app) のアイデアに保存しました", "Saved to \(app) Ideas") }
    public static func pending(_ n: Int) -> String { t("待上传 \(n) 条", "未アップロード \(n) 件", n == 1 ? "1 to Upload" : "\(n) to Upload") }
    public static var keptOffline: String { t("没网，先存在本机，联网后自动上传。", "オフラインのため端末に保存しました。接続したら自動でアップロードします。", "Offline: kept on this iPhone, uploads when you're back online.") }
    public static var audioKept: String { t("录音先存在本机，联网后自动上传并转成文字。", "録音を端末に保存しました。接続したら自動でアップロードして文字に起こします。", "The recording is kept on this iPhone; it uploads and is transcribed when you're back online.") }
    public static var sttLater: String { t("这次没转成文字，录音先存着，稍后自动转。", "今回は文字にできませんでした。録音を保存し、後で自動で起こします。", "Couldn't transcribe now; the recording is kept and transcribed later.") }
    public static var micDenied: String { t("在「设置 → 隐私与安全性 → 麦克风」里允许这个 App，才能录音。", "「設定 → プライバシーとセキュリティ → マイク」でこの App を許可すると録音できます。", "Allow this app in Settings → Privacy & Security → Microphone to record.") }
    public static var tooShort: String { t("说话时间太短", "話す時間が短すぎます", "Too short") }
    public static var nothing: String { t("没有可存的内容", "保存できる内容がありません", "Nothing to save") }
    public static var photo: String { t("［照片］", "［写真］", "[Photo]") }
    public static var webPage: String { t("网页", "ウェブページ", "Web page") }
    public static var noProject: String { t("不挂项目", "プロジェクトなし", "No Project") }
}
