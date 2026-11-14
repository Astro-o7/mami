import { useEffect, useRef, useState } from 'react';
import { locale, t } from '../lib/i18n';
import { FREE_FALL, jumpHeight, requestMotion, startAirtime } from '../lib/airtime';
import { Icon } from './icons';
import { Modal } from './ui';

const num = (v: number, d: number) => v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * Try the jump meter at home: the same detector as on the piste, but without the "only while
 * skiing" rule. Shows the live sensor so you can see what it sees.
 */
export function JumpTest({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<'idle' | 'on' | 'blocked' | 'none'>('idle');
  const [jumps, setJumps] = useState<number[]>([]);
  const [live, setLive] = useState({ g: 9.8, falling: false, low: 9.8, rate: 0 });
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => () => stop.current?.(), []);

  const start = async () => {
    if (typeof DeviceMotionEvent === 'undefined') return setState('none');
    if (!(await requestMotion())) return setState('blocked');
    setState('on');
    let g = 9.8;
    let falling = false;
    let samples: [number, number][] = [];
    let raf = 0;
    stop.current = startAirtime(
      (ms) => {
        navigator.vibrate?.(60); // you feel it count, with the phone in your pocket
        setJumps((j) => [ms, ...j].slice(0, 8));
      },
      (v, f) => {
        g = v;
        falling = f;
        samples.push([performance.now(), v]);
      }
    );
    // the sensor fires 60+ times a second; the screen only needs a calm update
    const tick = () => {
      const now = performance.now();
      samples = samples.filter(([ts]) => now - ts < 2000);
      setLive({ g, falling, low: samples.length ? Math.min(...samples.map(([, v]) => v)) : g, rate: Math.round(samples.filter(([ts]) => now - ts < 1000).length) });
      raf = window.setTimeout(tick, 100);
    };
    tick();
    const prev = stop.current;
    stop.current = () => {
      prev();
      clearTimeout(raf);
    };
  };

  return (
    <Modal onClose={onClose}>
      <h3>
        <Icon name="sparkle" /> {t('Test the jump meter', 'Test de sprongmeter')}
      </h3>
      <div className="sub" style={{ marginBottom: 12 }}>
        {t(
          'Put your phone in a zipped pocket and hop on the spot, or drop it from about 50 cm onto a bed. A hop of 20 cm is about 0.4 s in the air. The phone buzzes for every jump it counts.',
          'Stop je telefoon in een dichte zak en spring op de plek, of laat hem van zo’n 50 cm op je bed vallen. Een sprongetje van 20 cm is ongeveer 0,4 s in de lucht. De telefoon trilt bij elke sprong die telt.'
        )}
      </div>

      {state === 'idle' && (
        <button className="btn primary block" onClick={start}>
          {t('Start the sensor', 'Start de sensor')}
        </button>
      )}
      {state === 'blocked' && <div className="empty small">{t('Motion access is blocked. Allow it in your phone settings.', 'Bewegingstoegang is geblokkeerd. Sta het toe in je telefooninstellingen.')}</div>}
      {state === 'none' && <div className="empty small">{t('This device has no motion sensor.', 'Dit toestel heeft geen bewegingssensor.')}</div>}

      {state === 'on' && (
        <>
          <div className="card" style={{ padding: 14 }}>
            <div className="between">
              <b>{live.falling ? t('In the air!', 'In de lucht!') : t('On the ground', 'Op de grond')}</b>
              <span className="num muted small">
                {num(live.g, 1)} m/s² · {live.rate} Hz
              </span>
            </div>
            <div className="bar" style={{ marginTop: 10, height: 10 }}>
              <i style={{ width: `${Math.min(100, (live.g / 30) * 100)}%`, background: live.falling ? 'var(--good)' : 'var(--accent)', transition: 'width 0.1s' }} />
            </div>
            <div className="muted small" style={{ marginTop: 8 }}>
              {t('Still: about 9.8. In the air it drops below', 'Stil: ongeveer 9,8. In de lucht zakt het onder')} {num(FREE_FALL, 1)}. {t('Lowest last 2 s', 'Laagste laatste 2 s')}: <b className="num">{num(live.low, 1)}</b>
            </div>
            {live.rate > 0 && live.rate < 40 && <div className="small" style={{ marginTop: 8, color: 'var(--warn)' }}>{t('Your phone gives few readings a second; short hops may be missed.', 'Je telefoon geeft weinig metingen per seconde; korte sprongetjes kunnen gemist worden.')}</div>}
            {live.rate === 0 && <div className="small" style={{ marginTop: 8, color: 'var(--warn)' }}>{t('No sensor data yet. Move the phone a bit.', 'Nog geen sensordata. Beweeg de telefoon even.')}</div>}
          </div>

          <div className="sub" style={{ margin: '14px 0 6px' }}>
            {t('Jumps', 'Sprongen')}
          </div>
          {!jumps.length && <div className="muted small">{t('None yet. Jump!', 'Nog geen. Spring!')}</div>}
          {jumps.map((ms, i) => (
            <div key={jumps.length - i} className="between" style={{ padding: '6px 0', borderTop: i ? '1px solid var(--line)' : undefined }}>
              <b className="num">{num(ms / 1000, 2)} s</b>
              <span className="muted num">≈ {Math.round(jumpHeight(ms) * 100)} cm</span>
            </div>
          ))}
        </>
      )}
      <div className="muted small" style={{ marginTop: 14 }}>
        {t(
          'Keep the screen on while you test: phones pause the motion sensor when the screen is off. A loose phone in a wide pocket swings and reads less cleanly than one that sits tight.',
          'Houd het scherm aan tijdens het testen: telefoons zetten de bewegingssensor stil als het scherm uit is. Een losse telefoon in een wijde zak slingert en meet minder strak dan een die vastzit.'
        )}
      </div>
    </Modal>
  );
}
