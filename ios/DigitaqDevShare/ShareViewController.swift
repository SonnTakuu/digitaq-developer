// T-275: the share sheet's "Digitaq Dev": a web page, a picture or text becomes one idea at once and the panel
// closes by itself. The work is the shared DigitaqIdeaKit; this file only says which server and which name.
import DigitaqIdeaKit
import UIKit

final class ShareViewController: IdeaShareController {
    override var appName: String { "Developer" }
    override func makeUploader() -> IdeaUploader? { DeveloperIdeaBackend.uploader() }
}
