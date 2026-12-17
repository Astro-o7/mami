import Foundation

/**
 * The turn detector, line for line the same as src/lib/turns.ts and
 * android/.../TurnDetector.java: rotation around "up" (the accelerometer averaged over 3 s)
 * from the gyroscope, the load from the strength of the acceleration. Pure Swift, so the
 * simulator self-test can check it against the TypeScript one.
 */
public final class TurnDetector {
    static let G = 9.81
    static let GRAVITY_TAU = 3000.0
    static let SMOOTH_TAU = 250.0
    static let ON = 0.5
    static let OFF = 0.25
    static let MIN_MS = 350.0
    static let MAX_MS = 4000.0
    static let MIN_DEG = 20.0
    static let MAX_DEG = 300.0

    private var last = -1.0
    private var gx = 0.0, gy = 0.0, gz = 0.0
    private var w = 0.0
    private var load = 1.0
    private var dir = 0.0
    private var t0 = 0.0
    private var heading = 0.0
    private var sumLoad = 0.0
    private var n = 0.0
    private var peak = 0.0

    public init() {}

    static func leanOf(_ load: Double) -> Double {
        atan(max(0, load * load - 1).squareRoot()) * 180 / Double.pi
    }

    /** JavaScript's Math.round */
    private static func round(_ x: Double) -> Double { (x + 0.5).rounded(.down) }

    private func end(_ now: Double) -> [Double]? {
        let ms = now - t0
        let deg = abs(heading) * 180 / Double.pi
        let d = dir
        let mean = n > 0 ? sumLoad / n : 1
        let top = peak
        dir = 0
        if ms < Self.MIN_MS || ms > Self.MAX_MS || deg < Self.MIN_DEG || deg > Self.MAX_DEG { return nil }
        return [now, d > 0 ? 1 : -1, Self.round(ms), Self.round(deg), Self.round(Self.leanOf(mean) * 10) / 10, Self.round(top * 100) / 100]
    }

    private static func sign(_ x: Double) -> Double { x > 0 ? 1 : x < 0 ? -1 : 0 }

    /**
     * One reading: time (ms), acceleration including gravity (m/s², the Android way: +9.81 up
     * at rest) and rotation rate (rad/s). Returns [end, dir, ms, degrees, lean, peak] when a turn ends.
     */
    public func push(_ t: Double, _ ax: Double, _ ay: Double, _ az: Double, _ wx: Double, _ wy: Double, _ wz: Double) -> [Double]? {
        if last < 0 {
            last = t
            gx = ax
            gy = ay
            gz = az
            return nil
        }
        let dt = min(200, max(0, t - last))
        last = t
        if dt == 0 { return nil }
        let kg = dt / (Self.GRAVITY_TAU + dt)
        gx += (ax - gx) * kg
        gy += (ay - gy) * kg
        gz += (az - gz) * kg
        let gn = (gx * gx + gy * gy + gz * gz).squareRoot()
        if gn < 1 { return nil }
        let ks = dt / (Self.SMOOTH_TAU + dt)
        w += ((wx * gx + wy * gy + wz * gz) / gn - w) * ks
        load += ((ax * ax + ay * ay + az * az).squareRoot() / Self.G - load) * ks

        var out: [Double]? = nil
        if dir != 0 && (abs(w) < Self.OFF || Self.sign(w) != dir) { out = end(t) }
        if dir == 0 && abs(w) >= Self.ON {
            dir = Self.sign(w)
            t0 = t
            heading = 0
            sumLoad = 0
            n = 0
            peak = 0
        }
        if dir != 0 {
            heading += w * dt / 1000
            sumLoad += load
            n += 1
            if load > peak { peak = load }
            if t - t0 > Self.MAX_MS + 1000 { dir = 0 }
        }
        return out
    }
}
