import Foundation
import Capacitor
import CoreLocation
import CoreMotion
import AVFoundation
import UIKit
import UserNotifications

// The iOS twin of android/app/src/main/java/app/mami/ski/MamiPowerPlugin.java: the same methods
// and the same answers, so the web app runs one code path on both phones. What iOS does
// differently is said where it happens.

private let RECORDING_ID = "mami.recording"
private let SAVER_ID = "mami.saver"
private let RECORDING_CATEGORY = "mami.recording"
private let STOP_ACTION = "mami.stop"
private let FIXES = "fixes.jsonl"
private let JUMPS = "jumps.jsonl"
private let TURNS = "turns.jsonl"
private let IMPACTS = "impacts.jsonl"
private let BATTERY = "battery.jsonl"

private func nowMs() -> Int64 { Int64((Date().timeIntervalSince1970 * 1000).rounded()) }

/** Line-per-entry files in Application Support: written while the web page sleeps, read back by it. */
enum Journal {
    private static let lock = NSLock()

    static func url(_ name: String) -> URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent(name)
    }

    static func append(_ name: String, _ line: String) {
        lock.lock()
        defer { lock.unlock() }
        let u = url(name)
        let data = Data((line + "\n").utf8)
        if let size = (try? FileManager.default.attributesOfItem(atPath: u.path))?[.size] as? Int, size > 8_000_000 {
            try? FileManager.default.removeItem(at: u) // about two days of fixes: something is wrong, start over
        }
        if let h = try? FileHandle(forWritingTo: u) {
            h.seekToEndOfFile()
            h.write(data)
            h.closeFile()
        } else {
            try? data.write(to: u)
        }
    }

    /** Every entry since the last call, oldest first; empties the file. */
    static func drain(_ name: String) -> [Any] {
        lock.lock()
        defer { lock.unlock() }
        let u = url(name)
        guard let text = try? String(contentsOf: u, encoding: .utf8) else { return [] }
        try? FileManager.default.removeItem(at: u)
        return text.split(separator: "\n").compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) }
    }
}

private func num(_ v: Double?) -> String {
    guard let v = v, v.isFinite else { return "null" }
    return String(v)
}

@objc(MamiPowerPlugin)
public class MamiPowerPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate, UNUserNotificationCenterDelegate {
    public let identifier = "MamiPowerPlugin"
    public let jsName = "MamiPower"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestLocation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lastLocation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saverSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startFixes", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFixMode", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopFixes", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drainBattery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "track", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "untrack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestNotifications", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saverNudge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelSaverNudge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notifyUser", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startJumps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopJumps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drainJumps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "testJumps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startTurns", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopTurns", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drainTurns", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "testTurns", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "selfTest", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "selfTestReport", returnType: CAPPluginReturnPromise)
    ]

    private let defaults = UserDefaults.standard
    private var manager: CLLocationManager?
    private var still = false
    private var askedAlways = false
    /** a requestLocation waiting for the person to answer iOS's question */
    private var authCall: CAPPluginCall?
    /** one coarse position for auto mode's "are we near the mountain?" */
    private var oneShot: OneShotLocation?
    private let motion = CMMotionManager()
    private let motionQueue: OperationQueue = {
        let q = OperationQueue()
        q.maxConcurrentOperationCount = 1
        q.name = "mami.jumps"
        return q
    }()
    private var detector = JumpDetector()
    private var turns = TurnDetector()
    private var lastImpact = -1e12
    private let turnQueue: OperationQueue = {
        let q = OperationQueue()
        q.maxConcurrentOperationCount = 1
        q.name = "mami.turns"
        return q
    }()
    private var lastBatteryCheck: Int64 = 0
    private var lastLevel = -1
    private var lastCharging = false

    // MARK: lifecycle

    override public func load() {
        UNUserNotificationCenter.current().delegate = self
        DispatchQueue.main.async {
            UIDevice.current.isBatteryMonitoringEnabled = true
            // iOS relaunched us (a significant location change) or we were killed mid-recording:
            // keep writing the journal before the web page is even back
            if self.defaults.bool(forKey: "mami.fixes.on") {
                self.still = self.defaults.bool(forKey: "mami.fixes.still")
                self.startLocation()
            }
        }
    }

    // MARK: location: one manager for both the live feed and the journal

    private func startLocation() {
        let m = manager ?? CLLocationManager()
        manager = m
        m.delegate = self
        m.activityType = .fitness
        m.pausesLocationUpdatesAutomatically = false
        m.showsBackgroundLocationIndicator = true
        applyMode(m)
        let status = m.authorizationStatus
        switch status {
        case .notDetermined:
            m.requestWhenInUseAuthorization()
        case .denied, .restricted:
            notifyListeners("fixError", data: ["message": "Location is not allowed for Mami. Allow it in Settings › Mami › Location."])
            return
        default:
            break
        }
        if status == .authorizedWhenInUse || status == .authorizedAlways {
            begin(m)
        }
    }

    private func applyMode(_ m: CLLocationManager) {
        // standing still (breakfast, lunch): only wake for 40 m of movement, and let the GPS
        // relax to ~10 m; skiing: every fix at full accuracy, about once a second
        m.distanceFilter = still ? 40 : kCLDistanceFilterNone
        m.desiredAccuracy = still ? kCLLocationAccuracyNearestTenMeters : kCLLocationAccuracyBestForNavigation
    }

    private func begin(_ m: CLLocationManager) {
        // background updates are only allowed with the 'location' background mode in Info.plist;
        // without 'Always' they still continue when they were started in the foreground
        m.allowsBackgroundLocationUpdates = true
        m.startUpdatingLocation()
        if m.authorizationStatus == .authorizedAlways {
            // lets iOS relaunch Mami after it was ended in the background (not after a force quit)
            m.startMonitoringSignificantLocationChanges()
        } else if !askedAlways {
            askedAlways = true
            m.requestAlwaysAuthorization()
        }
    }

    public func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        if let c = authCall, m.authorizationStatus != .notDetermined {
            authCall = nil
            c.resolve(["asked": true])
        }
        guard defaults.bool(forKey: "mami.fixes.on") else { return }
        switch m.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways:
            begin(m)
        case .denied, .restricted:
            notifyListeners("fixError", data: ["message": "Location is not allowed for Mami. Allow it in Settings › Mami › Location."])
        default:
            break
        }
    }

    public func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        for l in locations {
            let t = Int64((l.timestamp.timeIntervalSince1970 * 1000).rounded())
            let acc: Double? = l.horizontalAccuracy >= 0 ? l.horizontalAccuracy : nil
            if acc == nil { continue } // no position at all
            let alt: Double? = l.verticalAccuracy > 0 ? l.altitude : nil
            let speed: Double? = l.speed >= 0 ? l.speed : nil
            let heading: Double? = l.course >= 0 ? l.course : nil
            let sacc: Double? = speed != nil && l.speedAccuracy > 0 ? l.speedAccuracy : nil
            Journal.append(FIXES, "[\(t),\(l.coordinate.latitude),\(l.coordinate.longitude),\(num(acc)),\(num(alt)),\(num(speed)),\(num(heading)),\(num(sacc))]")
            var fix: [String: Any] = ["t": t, "lat": l.coordinate.latitude, "lng": l.coordinate.longitude, "acc": acc!]
            fix["alt"] = alt ?? NSNull()
            fix["speed"] = speed ?? NSNull()
            fix["heading"] = heading ?? NSNull()
            fix["sacc"] = sacc ?? NSNull()
            notifyListeners("fix", data: fix)
            sampleBattery(t)
        }
    }

    public func locationManager(_ m: CLLocationManager, didFailWithError error: Error) {
        if let e = error as? CLError, e.code == .denied {
            notifyListeners("fixError", data: ["message": "Location is not allowed for Mami. Allow it in Settings › Mami › Location."])
        }
        // other errors (no fix yet, a tunnel) are passing: the manager keeps trying
    }

    @objc func startFixes(_ call: CAPPluginCall) {
        still = call.getBool("still") ?? false
        defaults.set(true, forKey: "mami.fixes.on")
        defaults.set(still, forKey: "mami.fixes.still")
        DispatchQueue.main.async {
            self.startLocation()
            call.resolve()
        }
    }

    @objc func setFixMode(_ call: CAPPluginCall) {
        still = call.getBool("still") ?? false
        defaults.set(still, forKey: "mami.fixes.still")
        DispatchQueue.main.async {
            if let m = self.manager { self.applyMode(m) }
            call.resolve()
        }
    }

    @objc func stopFixes(_ call: CAPPluginCall) {
        defaults.set(false, forKey: "mami.fixes.on")
        DispatchQueue.main.async {
            self.manager?.stopUpdatingLocation()
            self.manager?.stopMonitoringSignificantLocationChanges()
            self.manager?.allowsBackgroundLocationUpdates = false
            call.resolve()
        }
    }

    /** Every fix journaled since the last call, and when Stop was pressed in the notification. */
    @objc func drain(_ call: CAPPluginCall) {
        let stopAt = defaults.double(forKey: "mami.stopAt")
        defaults.set(0, forKey: "mami.stopAt")
        call.resolve(["fixes": Journal.drain(FIXES), "stopAt": stopAt])
    }

    // MARK: battery

    /** iOS gives the level in 5% steps; written only when it (or charging) changes, at most once a minute. */
    private func sampleBattery(_ t: Int64) {
        if t - lastBatteryCheck < 60_000 { return }
        lastBatteryCheck = t
        let d = UIDevice.current
        guard d.batteryLevel >= 0 else { return } // unknown (the simulator)
        let level = Int((d.batteryLevel * 100).rounded())
        let charging = d.batteryState == .charging || d.batteryState == .full
        if level <= 0 || level > 100 || (level == lastLevel && charging == lastCharging) { return }
        lastLevel = level
        lastCharging = charging
        Journal.append(BATTERY, "[\(t),\(level),\(charging ? 1 : 0)]")
    }

    @objc func drainBattery(_ call: CAPPluginCall) {
        call.resolve(["samples": Journal.drain(BATTERY)])
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let lm = self.manager ?? CLLocationManager()
            let auth = lm.authorizationStatus
            let d = UIDevice.current
            UNUserNotificationCenter.current().getNotificationSettings { s in
                var out: [String: Any] = [
                    // iOS has no per-app battery optimisation to switch off
                    "exempt": true,
                    "saver": ProcessInfo.processInfo.isLowPowerModeEnabled,
                    "notifications": s.authorizationStatus == .authorized || s.authorizationStatus == .provisional,
                    "location": auth == .authorizedAlways || auth == .authorizedWhenInUse,
                    "always": auth == .authorizedAlways,
                    "precise": lm.accuracyAuthorization == .fullAccuracy,
                    "charging": d.batteryState == .charging || d.batteryState == .full
                ]
                if d.batteryLevel >= 0 { out["level"] = Int((d.batteryLevel * 100).rounded()) }
                call.resolve(out)
            }
        }
    }

    /** Android asks to be left out of battery optimisation; iOS has no such thing. */
    /**
     * Asks iOS for location: the first time "While Using" (only after that question does Mami's
     * page in Settings have a Location row at all), the next time "Change to Always Allow".
     * asked = false: iOS won't ask again, only Settings can change it now.
     */
    @objc func requestLocation(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let m = self.manager ?? CLLocationManager()
            self.manager = m
            m.delegate = self
            switch m.authorizationStatus {
            case .notDetermined:
                self.authCall?.resolve(["asked": false])
                self.authCall = call // resolved when the person answers
                m.requestWhenInUseAuthorization()
            case .authorizedWhenInUse where !self.askedAlways:
                self.askedAlways = true
                m.requestAlwaysAuthorization()
                call.resolve(["asked": true])
            default:
                call.resolve(["asked": false])
            }
        }
    }

    /**
     * Where the phone roughly is, for auto mode's 30 km check: the position iOS already has
     * (no GPS at all), else one coarse fix from cell towers and wifi. Nothing without permission.
     */
    @objc func lastLocation(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let st = CLLocationManager().authorizationStatus
            guard st == .authorizedAlways || st == .authorizedWhenInUse else { return call.resolve([:]) }
            let fresh = { (l: CLLocation) in Date().timeIntervalSince(l.timestamp) < 3 * 3600 }
            if let l = self.manager?.location ?? CLLocationManager().location, fresh(l) {
                return call.resolve(Self.coarse(l))
            }
            guard self.oneShot == nil else { return call.resolve([:]) }
            let o = OneShotLocation { l in
                self.oneShot = nil
                call.resolve(l.map(Self.coarse) ?? [:])
            }
            self.oneShot = o
            o.start()
        }
    }

    private static func coarse(_ l: CLLocation) -> [String: Any] {
        ["lat": l.coordinate.latitude, "lng": l.coordinate.longitude, "t": l.timestamp.timeIntervalSince1970 * 1000]
    }

    @objc func request(_ call: CAPPluginCall) {
        call.resolve()
    }

    /** iOS has no link to Low Power Mode: open Mami's own page in Settings instead. */
    @objc func saverSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
            call.resolve()
        }
    }

    // MARK: notifications

    @objc func requestNotifications(_ call: CAPPluginCall) {
        // in the simulator self-test nobody can tap "Allow": ask provisionally (granted without a
        // question, delivered quietly), so the screenshots show the app and not the question
        let testing = FileManager.default.fileExists(atPath: documents.appendingPathComponent("selftest-request").path)
        let options: UNAuthorizationOptions = testing ? [.provisional, .alert, .sound] : [.alert, .sound, .badge]
        UNUserNotificationCenter.current().requestAuthorization(options: options) { granted, _ in
            call.resolve(["granted": granted])
        }
    }

    /**
     * The recording notification. iOS has no notification that stays put, so this is a quiet one
     * (no sound, no banner: straight into Notification Centre and the lock screen) with a Stop
     * button, replaced as the day goes on. The blue location pill shows Mami is measuring.
     */
    @objc func track(_ call: CAPPluginCall) {
        let stop = UNNotificationAction(identifier: STOP_ACTION, title: call.getString("stop") ?? "Stop", options: [.destructive])
        let center = UNUserNotificationCenter.current()
        center.setNotificationCategories([UNNotificationCategory(identifier: RECORDING_CATEGORY, actions: [stop], intentIdentifiers: [], options: [])])
        let c = UNMutableNotificationContent()
        c.title = call.getString("title") ?? "Mami"
        c.body = call.getString("text") ?? ""
        c.categoryIdentifier = RECORDING_CATEGORY
        c.threadIdentifier = RECORDING_ID
        c.interruptionLevel = .passive
        c.sound = nil
        center.add(UNNotificationRequest(identifier: RECORDING_ID, content: c, trigger: nil))
        call.resolve()
    }

    @objc func untrack(_ call: CAPPluginCall) {
        let center = UNUserNotificationCenter.current()
        center.removeDeliveredNotifications(withIdentifiers: [RECORDING_ID])
        center.removePendingNotificationRequests(withIdentifiers: [RECORDING_ID])
        call.resolve()
    }

    private func post(_ id: String, _ title: String, _ body: String) {
        let c = UNMutableNotificationContent()
        c.title = title
        c.body = body
        c.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
    }

    @objc func saverNudge(_ call: CAPPluginCall) {
        post(SAVER_ID, call.getString("title") ?? "Mami", call.getString("text") ?? "")
        call.resolve()
    }

    @objc func cancelSaverNudge(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [SAVER_ID])
        call.resolve()
    }

    /** A plain notification (meetups, lift alerts, the evening summary). */
    @objc func notifyUser(_ call: CAPPluginCall) {
        post("mami." + (call.getString("id") ?? UUID().uuidString), call.getString("title") ?? "Mami", call.getString("body") ?? "")
        call.resolve()
    }

    public func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        if response.actionIdentifier == STOP_ACTION {
            // kept on disk too: the web page may be asleep, it reads it at its next catch-up
            defaults.set(Double(nowMs()), forKey: "mami.stopAt")
            notifyListeners("stop", data: [:])
        }
        done()
    }

    public func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        // with the app open: the recording one only in the list, the others as a banner
        done(notification.request.identifier == RECORDING_ID ? [.list] : [.banner, .list, .sound])
    }

    // MARK: jumps

    @objc func startJumps(_ call: CAPPluginCall) {
        guard motion.isAccelerometerAvailable else { return call.resolve(["ok": false]) }
        if !motion.isAccelerometerActive {
            detector = JumpDetector()
            motion.accelerometerUpdateInterval = 0.01 // 100 Hz, like Android: the airtime to about 0.01 s
            motion.startAccelerometerUpdates(to: motionQueue) { [weak self] data, _ in
                guard let self = self, let a = data?.acceleration else { return }
                // CoreMotion gives g; the detector works in m/s², like Android's sensor
                let g = (a.x * a.x + a.y * a.y + a.z * a.z).squareRoot() * 9.80665
                let t = data!.timestamp * 1000 // ms since boot, the same clock as systemUptime
                let air = self.detector.push(g, t)
                if air < 0 { return }
                // from the sensor clock to wall-clock time, for lining up with the GPS track
                let landed = nowMs() - Int64((ProcessInfo.processInfo.systemUptime * 1000 - self.detector.landedAt).rounded())
                Journal.append(JUMPS, "[\(landed),\(Int64(air))]")
            }
        }
        call.resolve(["ok": true])
    }

    @objc func stopJumps(_ call: CAPPluginCall) {
        motion.stopAccelerometerUpdates()
        call.resolve()
    }

    /** Every jump since the last call: [[landing time (epoch ms), airtime (ms)], …]. iOS hands readings over one by one, so there is no batch to flush. */
    @objc func drainJumps(_ call: CAPPluginCall) {
        call.resolve(["jumps": Journal.drain(JUMPS), "running": motion.isAccelerometerActive])
    }

    /** For the self-test: a fresh detector over given readings [[g, t], …], the airtimes it finds. */
    @objc func testJumps(_ call: CAPPluginCall) {
        let raw = call.options["samples"] as? [Any] ?? []
        let d = JumpDetector()
        var out: [Double] = []
        for item in raw {
            guard let s = item as? [Any], s.count >= 2, let g = (s[0] as? NSNumber)?.doubleValue, let t = (s[1] as? NSNumber)?.doubleValue else { continue }
            let air = d.push(g, t)
            if air >= 0 { out.append(air) }
        }
        call.resolve(["jumps": out])
    }

    // MARK: voice coach

    private let speaker = Speaker()

    /** Says a few words (the voice coach), ducking music, also in the background. */
    @objc func speak(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let lang = call.getString("lang") ?? "nl"
        DispatchQueue.main.async { self.speaker.say(text, lang == "nl" ? "nl-NL" : "en-GB") }
        call.resolve()
    }

    // MARK: turns

    /**
     * Turn analysis through the recorded ski day: device motion (accelerometer and gyroscope) at
     * 25 Hz. CoreMotion reports acceleration the other way round from Android (a phone lying
     * face up reads z = -1 g), so it is turned around for the shared detector.
     */
    @objc func startTurns(_ call: CAPPluginCall) {
        guard motion.isDeviceMotionAvailable else { return call.resolve(["ok": false]) }
        if !motion.isDeviceMotionActive {
            turns = TurnDetector()
            motion.deviceMotionUpdateInterval = 0.04
            motion.startDeviceMotionUpdates(to: turnQueue) { [weak self] m, _ in
                guard let self = self, let m = m else { return }
                let k = -9.80665
                let a = m.gravity, u = m.userAcceleration, r = m.rotationRate
                let t = m.timestamp * 1000 // ms since boot
                // a hard knock (≥ 3 g) for the fall detector
                let g = ((a.x + u.x) * (a.x + u.x) + (a.y + u.y) * (a.y + u.y) + (a.z + u.z) * (a.z + u.z)).squareRoot()
                if g >= 3, t - self.lastImpact > 5000 {
                    self.lastImpact = t
                    let at = nowMs() - Int64((ProcessInfo.processInfo.systemUptime * 1000 - t).rounded())
                    Journal.append(IMPACTS, "[\(at),\((g * 10).rounded() / 10)]")
                }
                guard let turn = self.turns.push(t, (a.x + u.x) * k, (a.y + u.y) * k, (a.z + u.z) * k, r.x, r.y, r.z) else { return }
                let end = nowMs() - Int64((ProcessInfo.processInfo.systemUptime * 1000 - turn[0]).rounded())
                Journal.append(TURNS, "[\(end),\(Int(turn[1])),\(Int(turn[2])),\(Int(turn[3])),\(turn[4]),\(turn[5])]")
            }
        }
        call.resolve(["ok": true])
    }

    @objc func stopTurns(_ call: CAPPluginCall) {
        motion.stopDeviceMotionUpdates()
        call.resolve()
    }

    /** Every turn since the last call: [[end (epoch ms), dir, ms, degrees, lean, peak], …]. */
    @objc func drainTurns(_ call: CAPPluginCall) {
        call.resolve(["turns": Journal.drain(TURNS), "impacts": Journal.drain(IMPACTS), "running": motion.isDeviceMotionActive])
    }

    /** For the self-test: a fresh detector over readings [[t, ax, ay, az, wx, wy, wz], …], the turns it finds. */
    @objc func testTurns(_ call: CAPPluginCall) {
        let raw = call.options["samples"] as? [Any] ?? []
        let d = TurnDetector()
        var out: [[Double]] = []
        for item in raw {
            guard let s = item as? [Any], s.count >= 7 else { continue }
            let v = s.prefix(7).map { ($0 as? NSNumber)?.doubleValue ?? 0 }
            if let turn = d.push(v[0], v[1], v[2], v[3], v[4], v[5], v[6]) { out.append(turn) }
        }
        call.resolve(["turns": out])
    }

    // MARK: self-test (simulator CI only: a file the test runner puts in Documents)

    private var documents: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }

    @objc func selfTest(_ call: CAPPluginCall) {
        let phase = (try? String(contentsOf: documents.appendingPathComponent("selftest-request"), encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        call.resolve(["phase": phase])
    }

    @objc func selfTestReport(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let name = call.getString("name") ?? "selftest-report.json"
        try? Data(text.utf8).write(to: documents.appendingPathComponent(name))
        call.resolve()
    }
}

/** One rough position (kilometres are fine), then the location manager is let go. */
final class OneShotLocation: NSObject, CLLocationManagerDelegate {
    private let m = CLLocationManager()
    private var done: ((CLLocation?) -> Void)?

    init(_ done: @escaping (CLLocation?) -> Void) {
        self.done = done
        super.init()
        m.delegate = self
        m.desiredAccuracy = kCLLocationAccuracyThreeKilometers
    }

    func start() {
        m.requestLocation()
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { self.finish(nil) }
    }

    private func finish(_ l: CLLocation?) {
        guard let d = done else { return }
        done = nil
        m.stopUpdatingLocation()
        d(l)
    }

    func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) { finish(locations.last) }
    func locationManager(_ m: CLLocationManager, didFailWithError error: Error) { finish(nil) }
}

/** Speaks with music turned down, and gives the music back when done. */
final class Speaker: NSObject, AVSpeechSynthesizerDelegate {
    private let synth = AVSpeechSynthesizer()

    override init() {
        super.init()
        synth.delegate = self
    }

    func say(_ text: String, _ language: String) {
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playback, mode: .voicePrompt, options: [.duckOthers])
        try? s.setActive(true)
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: language)
        synth.stopSpeaking(at: .immediate)
        synth.speak(u)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
