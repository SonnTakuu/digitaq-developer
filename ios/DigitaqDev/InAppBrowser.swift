import UIKit
import WebKit
import SafariServices

/// T-149 内置浏览器。看板自己的页面照旧在主页面里切换；独立页（/glasses）和外部网址不再整页替换主页面：
/// - 外部网址：`SFSafariViewController`（系统内置浏览器，进程在 App 之外，不受 WKAppBoundDomains 限制，带「完成」）。
/// - 站内独立页：SFSafariViewController 与 App 里的 WKWebView 不共享登录，配对页会要求重新登录，
///   所以用同一份网站数据的 WKWebView 弹层，顶上同样有「完成」。
@MainActor
enum InAppBrowser {
    static func isStandalone(_ url: URL) -> Bool {
        ShellConfig.isAllowed(url) && (url.path == "/glasses" || url.path.hasPrefix("/glasses/"))
    }

    /// 返回 true 表示已接管（主页面不要再跳转）。
    @discardableResult
    static func open(_ url: URL, from host: UIViewController?) -> Bool {
        guard let host else { return false }
        let top = topmost(of: host)
        if ShellConfig.isAllowed(url) {
            guard isStandalone(url) else { return false }
            top.present(UINavigationController(rootViewController: PageController(url: url)), animated: true)
            return true
        }
        guard let s = url.scheme?.lowercased(), s == "https" || s == "http" else { return false }
        top.present(SFSafariViewController(url: url), animated: true)
        return true
    }

    /// T-494：看方案页。同样用内置 Safari 打开，再在它上面挂「边看边说」的竖录音键（挂到 card 这张方案卡上）。
    /// 不是 http(s) 的不走这里（返回 false，调用方照旧）。方案页永远在 Safari 里开，不论它在不在 App 的允许站里（测试包的站就是原型站）。
    @discardableResult
    static func openPlan(_ url: URL, card: String, from host: UIViewController?) -> Bool {
        guard let host, !card.isEmpty,
              let s = url.scheme?.lowercased(), s == "https" || s == "http" else { return false }
        let top = topmost(of: host)
        let safari = SFSafariViewController(url: url)
        top.present(safari, animated: true) { PlanVoiceRail.attach(to: safari, card: card) }
        return true
    }

    private static func topmost(of vc: UIViewController) -> UIViewController {
        var t = vc
        while let p = t.presentedViewController, !p.isBeingDismissed { t = p }
        return t
    }

    /// 站内独立页弹层：和主页面同一份登录与网站数据，只放这一页。
    final class PageController: UIViewController, WKNavigationDelegate, WKUIDelegate {
        private let url: URL
        private var web: WKWebView!

        init(url: URL) { self.url = url; super.init(nibName: nil, bundle: nil) }
        required init?(coder: NSCoder) { fatalError() }

        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .systemBackground
            navigationItem.rightBarButtonItem = UIBarButtonItem(primaryAction: UIAction(title: BoardWords.t("完成", "完了", "Done")) { [weak self] _ in
                self?.dismiss(animated: true)
            })
            let cfg = WKWebViewConfiguration()
            cfg.websiteDataStore = .default()
            cfg.limitsNavigationsToAppBoundDomains = ShellConfig.limitsAppBoundNavigation
            web = WKWebView(frame: view.bounds, configuration: cfg)
            web.navigationDelegate = self
            web.uiDelegate = self
            #if DEBUG
            web.isInspectable = true
            #endif
            web.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(web)
            NSLayoutConstraint.activate([
                web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
                web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            ])
            title = url.host
            web.load(URLRequest(url: url))
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if (action.targetFrame?.isMainFrame ?? true), !ShellConfig.isAllowed(action.request.url) {
                if let u = action.request.url { InAppBrowser.open(u, from: self) }
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let u = action.request.url { if ShellConfig.isAllowed(u) { webView.load(action.request) } else { InAppBrowser.open(u, from: self) } }
            return nil
        }
    }
}
