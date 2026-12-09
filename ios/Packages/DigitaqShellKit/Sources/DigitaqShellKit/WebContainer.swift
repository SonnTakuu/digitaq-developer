import UIKit
import WebKit

/// Full-screen persistent web container. App navigation policy and media host allowlist stay with the product.
@MainActor
public final class WebContainer: NSObject, WKUIDelegate {
    /// Keep input focus at page scale 1; raw Swift string preserves JavaScript regex escapes.
    /// Edits the page's own viewport tag(s) once the head is parsed. Creating a tag at document start (before the page's
    /// tag exists) left the page with a second, later-edited tag without `viewport-fit=cover`, so every
    /// `env(safe-area-inset-*)` read 0 and the page drew under the status bar (T-275 / T-310).
    public static let viewportScript = #"""
    (function(){function fix(){var ms=document.querySelectorAll('meta[name=viewport]');if(!ms.length){var n=document.createElement('meta');n.name='viewport';n.content='width=device-width, initial-scale=1';(document.head||document.documentElement).appendChild(n);ms=[n]}
    [].forEach.call(ms,function(m){var c=(m.content||'').replace(/(^|,)\s*(maximum-scale|user-scalable)\s*=[^,]*/g,'').replace(/^\s*,/,'');m.content=c+(c?', ':'')+'maximum-scale=1, user-scalable=no'})}
    document.addEventListener('DOMContentLoaded',fix)})();
    """#
    public private(set) var webView: WKWebView!
    /// 选中文字的系统菜单（T-434）；webView 就是它。
    public var selectionMenu: SelectionMenuWebView? { webView as? SelectionMenuWebView }
    /// target=_blank / window.open 的地址先问产品：返回 true 就由产品接管（内置浏览器）。
    public var openLink: ((URL) -> Bool)?
    private weak var host: UIViewController?
    private let isAllowed: (URL?) -> Bool
    #if DEBUG && targetEnvironment(simulator)
    public var debugMicrophoneOrigin: URL?
    #endif
    private let mediaHosts: () -> Set<String>

    public init(host: UIViewController, configuration: WKWebViewConfiguration, navigationDelegate: WKNavigationDelegate,
                isAllowed: @escaping (URL?) -> Bool, mediaHosts: @escaping () -> Set<String>) {
        self.host = host
        self.isAllowed = isAllowed
        self.mediaHosts = mediaHosts
        super.init()
        webView = SelectionMenuWebView(frame: host.view.bounds, configuration: configuration)
        webView.navigationDelegate = navigationDelegate
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = false                       // 长按链接 / 图片不出系统的预览和菜单（网页自己处理长按）
        #if DEBUG
        webView.isInspectable = true
        #endif
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false                      // 下拉不回弹出白边
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.alwaysBounceHorizontal = false
        webView.scrollView.minimumZoomScale = 1
        webView.scrollView.maximumZoomScale = 1
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.translatesAutoresizingMaskIntoConstraints = false
        host.view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: host.view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: host.view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: host.view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: host.view.trailingAnchor),
        ])
    }

    public func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // target=_blank：产品接管的（内置浏览器）先走；其余服务器内的在当前页打开，别的交给系统浏览器。
        if let u = action.request.url {
            if openLink?(u) == true { return nil }
            if isAllowed(u) { webView.load(action.request) } else { UIApplication.shared.open(u) }
        }
        return nil
    }

    public func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        presentOrFallback(a) { completionHandler() }
    }

    public func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        presentOrFallback(a) { completionHandler(false) }
    }

    public func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        presentOrFallback(a) { completionHandler(nil) }
    }

    public func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        // 系统级的麦克风 / 相机授权仍会各问一次；这里只是不再对服务器域名重复问网页级的那一次。
        #if DEBUG && targetEnvironment(simulator)
        if let local = debugMicrophoneOrigin, type == .microphone,
           origin.protocol == local.scheme, origin.host == local.host, origin.port == local.port {
            NSLog("[rec-test] WK microphone grant %@://%@:%ld", origin.protocol, origin.host, origin.port)
            decisionHandler(.grant)
            return
        }
        #endif
        decisionHandler(mediaHosts().contains(origin.host) ? .grant : .deny)
    }

    private func presentOrFallback(_ alert: UIAlertController, fallback: () -> Void) {
        if let host, host.presentedViewController == nil { host.present(alert, animated: true) } else { fallback() }
    }
}
