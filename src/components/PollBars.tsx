/**
 * Adapted from the Subframe Motion Library example "The results are in" (poll-results), which
 * adapted https://github.com/ddoemonn/interior/blob/314800833bf01e23e6ae74c2a17fbdaac3688c84/components/interior/poll-results.tsx
 * Kept: the clipped spring fills, the percentage written from the MotionValue as it moves, and
 * the winner's check popping in once the bars land. Changed: Mami's tokens, avatars and names
 * as the options, read-only results (the vote itself happens in the picker), MotionConfig for
 * reduced motion.
 *
 * MIT License
 *
 * Copyright (c) 2026 ozzy
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { animate, AnimatePresence, m, motionValue, useMotionValueEvent, useReducedMotion, useTransform } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

const FILL = { type: 'spring', stiffness: 210, damping: 34, mass: 0.9 } as const;
const POP = { type: 'spring', stiffness: 640, damping: 22, mass: 0.7 } as const;

export interface PollRow {
  id: string;
  label: string;
  votes: number;
  mine?: boolean;
}

function Row({ label, share, winner, mine, delay }: { label: string; share: number; winner: boolean; mine: boolean; delay: number }) {
  const reduce = useReducedMotion();
  const progress = useRef(motionValue(0)).current;
  const clipPath = useTransform(progress, (p) => `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0 round 7px)`);
  const [landed, setLanded] = useState(false);
  const readout = useRef<HTMLSpanElement | null>(null);
  useMotionValueEvent(progress, 'change', (p) => {
    const next = `${Math.round(p * 100)}%`;
    if (readout.current && readout.current.textContent !== next) readout.current.textContent = next;
  });
  useEffect(() => {
    if (reduce) {
      progress.jump(share);
      setLanded(true);
      return;
    }
    const c = animate(progress, share, { ...FILL, delay });
    let live = true;
    void c.then(() => live && setLanded(true));
    return () => {
      live = false;
      c.stop();
    };
  }, [share, reduce, progress, delay]);
  return (
    <div className={`poll-row ${mine ? 'mine' : ''}`} aria-label={`${label}, ${Math.round(share * 100)}%`}>
      <m.span className="poll-fill" aria-hidden="true" style={{ clipPath }} />
      <span className="poll-label" aria-hidden="true">
        {label}
      </span>
      <span className="poll-tick" aria-hidden="true">
        <AnimatePresence initial={false}>
          {winner && landed && (
            <m.svg viewBox="0 0 256 256" width="12" height="12" fill="none" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={POP}>
              <polyline points="216 72 104 184 48 128" stroke="currentColor" strokeWidth="26" strokeLinecap="round" strokeLinejoin="round" />
            </m.svg>
          )}
        </AnimatePresence>
      </span>
      <span className="poll-pct" ref={readout} aria-hidden="true">
        0%
      </span>
    </div>
  );
}

/** The vote's results as bars that fill to their share; the leader gets a check. */
export function PollBars({ rows }: { rows: PollRow[] }) {
  const total = rows.reduce((a, r) => a + r.votes, 0);
  const top = Math.max(0, ...rows.map((r) => r.votes));
  return (
    <div className="poll">
      {rows.map((r, i) => (
        <Row key={r.id} label={r.label} share={total ? r.votes / total : 0} winner={r.votes === top && top > 0} mine={!!r.mine} delay={i * 0.06} />
      ))}
    </div>
  );
}
