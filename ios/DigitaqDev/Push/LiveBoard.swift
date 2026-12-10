// T-088: the 「看板进度」 Live Activity. The app starts it when it comes to the foreground (Apple:
// an app normally has to be in the foreground to start one) and hands every push token to the
// server: the activity's update token, and the push-to-start token the server uses to start a
// fresh activity before the 8-hour limit (modules/board/server/collab/live.mjs).
import DigitaqNativeKit
import ActivityKit
import UIKit

@MainActor
enum LiveBoard {
    private static var started = false
    private static var watched = Set<String>()
    private static var startToken: String?

    /// didFinishLaunching: token observers must exist before the system starts an activity by push.
    static func start() {
        guard !started else { return }
        started = true
        Task { @MainActor in
            for await data in Activity<BoardActivityAttributes>.pushToStartTokenUpdates {
                let token = PushRules.hex(data)
                startToken = token
                await register(kind: "start", token: token, activityId: nil)
            }
        }
        Task { @MainActor in
            for await activity in Activity<BoardActivityAttributes>.activityUpdates { watch(activity) }
        }
        Activity<BoardActivityAttributes>.activities.forEach(watch)
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in await LiveBoard.ensureRunning() }
        }
    }

    /// Foreground: make sure one activity is showing, with the board's current numbers.
    static func ensureRunning() async {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        if let t = startToken { await register(kind: "start", token: t, activityId: nil) }   // first launch may have been logged out
        let running = Activity<BoardActivityAttributes>.activities.filter { $0.activityState == .active }
        guard case .success(let body) = await BoardAPI.get("/api/collab/live"),
              let s = body["state"] as? [String: Any], let state = decode(s) else { return }   // not logged in / not the Owner
        if let current = running.first {
            await current.update(ActivityContent(state: state, staleDate: nil))
            return
        }
        do {
            let activity = try Activity.request(attributes: BoardActivityAttributes(), content: ActivityContent(state: state, staleDate: nil), pushType: .token)
            watch(activity)
            NSLog("[DD live] started activity %@", activity.id)
        } catch {
            NSLog("[DD live] could not start: %@", "\(error)")
        }
    }

    private static func watch(_ activity: Activity<BoardActivityAttributes>) {
        guard !watched.contains(activity.id) else { return }
        watched.insert(activity.id)
        Task { @MainActor in
            for await data in activity.pushTokenUpdates {
                await register(kind: "activity", token: PushRules.hex(data), activityId: activity.id)
            }
        }
        Task { @MainActor in
            for await state in activity.activityStateUpdates where state == .ended || state == .dismissed {
                if let t = activity.pushToken { _ = await BoardAPI.post("/api/collab/live/tokens/remove", ["token": PushRules.hex(t)]) }
                watched.remove(activity.id)
            }
        }
    }

    private static func register(kind: String, token: String, activityId: String?) async {
        var body: [String: Any] = ["kind": kind, "token": token, "env": PushEnvironment.current, "topic": Bundle.main.bundleIdentifier ?? ""]
        if let activityId { body["activityId"] = activityId }
        switch await BoardAPI.post("/api/collab/live/tokens", body) {
        case .success: NSLog("[DD live] registered %@ token %@", kind, PushRules.mask(token))
        case .failure(let f): NSLog("[DD live] register %@ failed %ld", kind, f.status)
        }
    }

    private static func decode(_ s: [String: Any]) -> BoardActivityAttributes.ContentState? {
        guard let data = try? JSONSerialization.data(withJSONObject: s) else { return nil }
        return try? JSONDecoder().decode(BoardActivityAttributes.ContentState.self, from: data)
    }
}
