import Foundation
import UIKit
import UniformTypeIdentifiers

/// What arrived through the system share sheet: a web page (address + title), text, or a picture.
/// It is turned into one draft right away; a web page's summary is left to the server side (the PM sorts it in the background).
public enum IdeaShareIntake {
    public static func draft(from items: [NSExtensionItem], source: String = "share") async -> (IdeaDraft, Data?)? {
        var url: URL?, text: [String] = [], image: Data?
        for item in items {
            let title = (item.attributedTitle?.string ?? item.attributedContentText?.string)?.trimmingCharacters(in: .whitespacesAndNewlines)
            for p in item.attachments ?? [] {
                if url == nil, p.hasItemConformingToTypeIdentifier(UTType.url.identifier),
                   let u = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, !u.isFileURL {
                    url = u
                    if let title, !title.isEmpty, title != u.absoluteString { text.insert(title, at: 0) }
                } else if image == nil, p.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                    image = await jpeg(p)
                } else if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                          let s = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
                    // Some apps share a link as plain text only.
                    if url == nil, let u = URL(string: t), let scheme = u.scheme, ["http", "https"].contains(scheme), !t.contains(" ") { url = u }
                    else if !t.isEmpty, !text.contains(t) { text.append(t) }
                }
            }
            if url == nil, image == nil, text.isEmpty, let title, !title.isEmpty { text.append(title) }
        }
        guard url != nil || image != nil || !text.isEmpty else { return nil }
        var d = IdeaDraft(text: text.joined(separator: "\n"), url: url?.absoluteString, source: source)
        if url != nil, d.text.isEmpty { d.text = IdeaWords.webPage }
        return (d, image)
    }

    /// A picture as JPEG, longest side at most 2048 pt, so it fits the server's attachment limit.
    static func jpeg(_ p: NSItemProvider) async -> Data? {
        let any = try? await p.loadItem(forTypeIdentifier: UTType.image.identifier)
        var img: UIImage?
        if let u = any as? URL { img = (try? Data(contentsOf: u)).flatMap(UIImage.init(data:)) }
        else if let d = any as? Data { img = UIImage(data: d) }
        else if let i = any as? UIImage { img = i }
        guard let img else { return nil }
        let side = max(img.size.width, img.size.height), scale = min(1, 2048 / max(side, 1))
        let size = CGSize(width: (img.size.width * scale).rounded(), height: (img.size.height * scale).rounded())
        let fmt = UIGraphicsImageRendererFormat.default(); fmt.scale = 1
        let out = UIGraphicsImageRenderer(size: size, format: fmt).image { _ in img.draw(in: CGRect(origin: .zero, size: size)) }
        return out.jpegData(compressionQuality: 0.85)
    }
}
