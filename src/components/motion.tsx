/**
 * Motion pieces adapted from the Subframe Motion Library (subframe.com/motion), which adapted them
 * from Motion Primitives by ibelick:
 *   - Seg: "Sliding selection" (sliding-tabs), from components/core/animated-background.tsx
 *   - Words: "Word by word" (word-reveal), from components/core/text-effect.tsx
 *   - Rolling: "Digits on a roll" (sliding-number), from components/core/sliding-number.tsx
 *   - Panel: "A change of chapter" (transition-panel), from components/core/transition-panel.tsx
 * Changed for Mami: the app's tokens and markup, any number format (decimals, thousands), a
 * selection pill measured from the existing buttons, and the app-wide MotionConfig for reduced
 * motion.
 *
 * MIT License
 *
 * Copyright (c) 2024 ibelick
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
import { AnimatePresence, m, type MotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { Fragment, type CSSProperties, type HTMLAttributes, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

// ---------- sliding selection ----------

/**
 * A segmented control whose selection is one pill that slides, with momentum, to the option
 * you pick. Drop-in for `<div className="seg">`: the buttons inside keep their `on` class.
 */
export function Seg({ className = '', children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; w: number; y: number; h: number } | null>(null);
  const first = useRef(true);
  const measure = () => {
    const on = ref.current?.querySelector<HTMLElement>(':scope > button.on');
    const next = on ? { x: on.offsetLeft, w: on.offsetWidth, y: on.offsetTop, h: on.offsetHeight } : null;
    setBox((b) => (b && next && b.x === next.x && b.w === next.w && b.y === next.y && b.h === next.h ? b : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const ro = new ResizeObserver(measure);
    if (ref.current) ro.observe(ref.current);
    first.current = false;
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={`seg seg-js ${className}`} {...rest}>
      {box && (
        <m.span
          className="seg-pill"
          aria-hidden="true"
          style={{ top: box.y, height: box.h }}
          initial={false}
          animate={{ x: box.x, width: box.w }}
          transition={first.current ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 34 }}
        />
      )}
      {children}
    </div>
  );
}

// ---------- word by word ----------

/**
 * A short headline that rises in word by word out of its own mask. Screen readers get the
 * whole line once. Pass a new `text` and it plays again.
 */
export function Words({ text, as: Tag = 'span', className, style, stagger = 0.075 }: { text: string; as?: 'h1' | 'h2' | 'span' | 'div'; className?: string; style?: CSSProperties; stagger?: number }) {
  const MTag = m[Tag];
  return (
    <MTag key={text} className={className} style={style} aria-label={text} initial="hidden" animate="visible" variants={{ hidden: {}, visible: { transition: { staggerChildren: stagger } } }}>
      {text.split(' ').map((word, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span aria-hidden="true" className="word-mask">
            <m.span className="word" variants={{ hidden: { opacity: 0, y: '100%' }, visible: { opacity: 1, y: 0 } }} transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}>
              {word}
            </m.span>
          </span>
        </Fragment>
      ))}
    </MTag>
  );
}

// ---------- rolling digits ----------

function NumberRow({ value, n }: { value: MotionValue<number>; n: number }) {
  const y = useTransform(value, (latest) => {
    const place = ((latest % 10) + 10) % 10;
    const offset = (10 + n - place) % 10;
    return `${(offset > 5 ? offset - 10 : offset) * 100}%`;
  });
  return (
    <m.span className="roll-n" style={{ y }}>
      {n}
    </m.span>
  );
}

function Digit({ d }: { d: number }) {
  const reduce = useReducedMotion();
  const v = useSpring(d, { stiffness: 280, damping: 22, mass: 0.3 });
  useEffect(() => {
    if (reduce) v.jump(d);
    else v.set(d);
  }, [d, v, reduce]);
  return (
    <span className="roll-d">
      {Array.from({ length: 10 }, (_, n) => (
        <NumberRow key={n} value={v} n={n} />
      ))}
    </span>
  );
}

/**
 * A formatted number ("12,4", "1.250", "57") whose digits roll like an odometer when it
 * changes, each the short way round. Separators and units stay put; digits are keyed from the
 * right so the ones stay the ones when the number grows.
 */
export function Rolling({ text, className }: { text: string; className?: string }) {
  const chars = [...text];
  return (
    <span className={`roll ${className ?? ''}`} aria-label={text}>
      {chars.map((c, i) => {
        const key = chars.length - i;
        return /\d/.test(c) ? (
          <Digit key={`d${key}`} d={Number(c)} />
        ) : (
          <span key={`c${key}`} aria-hidden="true">
            {c}
          </span>
        );
      })}
    </span>
  );
}

// ---------- directional panel ----------

/**
 * Content that changes in place (tabs, steps): the old view slides 18 px away and blurs out as
 * the new one comes in from the other side. `index` sets the direction.
 */
export function Panel({ id, index, children }: { id: string; index: number; children: ReactNode }) {
  const prev = useRef(index);
  const dir = index === prev.current ? 0 : index > prev.current ? 1 : -1;
  useEffect(() => {
    prev.current = index;
  }, [index]);
  return (
    <div className="panel">
      <AnimatePresence initial={false} mode="popLayout" custom={dir}>
        <m.div
          key={id}
          custom={dir}
          variants={{
            enter: (d: number) => ({ opacity: 0, x: 18 * d, filter: d ? 'blur(2px)' : 'blur(0px)' }),
            center: { opacity: 1, x: 0, filter: 'blur(0px)' },
            exit: (d: number) => ({ opacity: 0, x: -18 * d, filter: d ? 'blur(2px)' : 'blur(0px)' })
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: 0.24, ease: [0.25, 1, 0.5, 1] }}
        >
          {children}
        </m.div>
      </AnimatePresence>
    </div>
  );
}

// ---------- a value that changes in place ----------

/**
 * Text that swaps with a short rise when it changes (a status, a label), instead of jumping.
 * Same timing as the panel: 0.24 s, out a little faster than in.
 */
export function Swap({ children, className }: { children: string; className?: string }) {
  return (
    <span className={`swap ${className ?? ''}`}>
      <AnimatePresence initial={false} mode="popLayout">
        <m.span
          key={children}
          initial={{ opacity: 0, y: '60%', filter: 'blur(2px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: '-60%', filter: 'blur(2px)', transition: { duration: 0.16 } }}
          transition={{ duration: 0.24, ease: [0.25, 1, 0.5, 1] }}
          style={{ display: 'inline-block' }}
        >
          {children}
        </m.span>
      </AnimatePresence>
    </span>
  );
}
