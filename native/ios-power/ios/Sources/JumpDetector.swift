import Foundation

/**
 * The jump detector, line for line the same as src/lib/airtime.ts and
 * android/.../JumpDetector.java: a median of three, two thresholds, a flight that must read
 * weightless on average, mid-air knocks ignored, take-off and landing timed between readings.
 * Pure Swift, no iOS, so the simulator self-test can check it against the TypeScript one.
 */
public final class JumpDetector {
    public static let FREE_FALL = 4.5
    static let GROUND = 6.5
    static let IMPACT = 13.0
    static let KNOCK_MS = 70.0
    static let UNSURE_MS = 220.0
    static let MAX_MEAN = 3.8
    static let MIN_MS = 160.0
    static let MAX_MS = 3000.0
    static let REFRACTORY_MS = 1000.0

    private var bt = [Double](repeating: 0, count: 3)
    private var bg = [Double](repeating: 0, count: 3)
    private var bn = 0
    private var hasPrev = false
    private var prevT = 0.0, prevG = 0.0
    private var flying = false
    private var t0 = 0.0
    private var hasEnd = false
    private var tEnd = 0.0
    private var sum = 0.0, cnt = 0.0, pSum = 0.0, pCnt = 0.0
    private var dt = 17.0
    private var lastRaw = 0.0
    private var hasImpact = false
    private var impact = 0.0
    private var lastLanding = -Double.infinity
    /** sensor time of the last landing (ms) */
    public private(set) var landedAt = 0.0

    public init() {}

    private static func cross(_ at: Double, _ ag: Double, _ bt: Double, _ bg: Double, _ level: Double) -> Double {
        if abs(bg - ag) > 6 { return (at + bt) / 2 }
        return ag == bg ? bt : at + ((level - ag) / (bg - ag)) * (bt - at)
    }

    /** Java's Math.round: floor(x + 0.5), so both apps give the same milliseconds. */
    private static func javaRound(_ x: Double) -> Double { (x + 0.5).rounded(.down) }

    private func finish(_ median: Double) -> Double {
        let end = hasImpact && impact >= median - 1 && impact - median <= 120 ? impact : median
        hasImpact = false
        let ms = end - t0
        let mean = sum / cnt
        flying = false
        hasEnd = false
        if ms >= max(JumpDetector.MIN_MS - dt / 2, 120) && ms <= JumpDetector.MAX_MS && mean <= JumpDetector.MAX_MEAN && end - lastLanding > JumpDetector.REFRACTORY_MS {
            lastLanding = end
            landedAt = end
            return JumpDetector.javaRound(ms)
        }
        return -1
    }

    /**
     * Feed one reading: the strength of the acceleration (m/s²) and its time (ms).
     * Returns the airtime in ms when a jump has just landed, otherwise -1.
     */
    public func push(_ gRaw: Double, _ now: Double) -> Double {
        if bn < 3 {
            bt[bn] = now
            bg[bn] = gRaw
            bn += 1
        } else {
            bt[0] = bt[1]; bg[0] = bg[1]
            bt[1] = bt[2]; bg[1] = bg[2]
            bt[2] = now; bg[2] = gRaw
        }
        if lastRaw != 0 && now > lastRaw { dt = min(100, dt * 0.9 + (now - lastRaw) * 0.1) }
        lastRaw = now
        if flying && !hasImpact && gRaw >= JumpDetector.GROUND && bn >= 2 && bg[bn - 2] < JumpDetector.GROUND {
            hasImpact = true
            impact = (bt[bn - 2] + now) / 2
        }
        if bn < 3 { return -1 }
        let a = bg[0], b = bg[1], c = bg[2]
        let g = max(min(a, b), min(max(a, b), c))
        let curT = bt[1]
        if !hasPrev {
            hasPrev = true
            prevT = curT
            prevG = g
            return -1
        }
        let lastT = prevT, lastG = prevG
        prevT = curT
        prevG = g

        if !flying {
            if g < JumpDetector.FREE_FALL {
                flying = true
                t0 = lastG >= JumpDetector.FREE_FALL ? JumpDetector.cross(lastT, lastG, curT, g, JumpDetector.FREE_FALL) : curT
                hasEnd = false
                sum = g
                cnt = 1
                pSum = 0
                pCnt = 0
                hasImpact = false
            }
            return -1
        }
        if g < JumpDetector.FREE_FALL {
            sum += pSum + g
            cnt += pCnt + 1
            pSum = 0
            pCnt = 0
            hasEnd = false
            hasImpact = false
            if curT - t0 > JumpDetector.MAX_MS + 500 { flying = false }
            return -1
        }
        if !hasEnd {
            hasEnd = true
            tEnd = lastG < JumpDetector.FREE_FALL ? JumpDetector.cross(lastT, lastG, curT, g, JumpDetector.FREE_FALL) : curT
        }
        pSum += g
        pCnt += 1
        let landed = g >= JumpDetector.IMPACT || (g >= JumpDetector.GROUND && curT - tEnd >= JumpDetector.KNOCK_MS) || curT - tEnd >= JumpDetector.UNSURE_MS
        if !landed { return -1 }
        return finish(tEnd)
    }
}
