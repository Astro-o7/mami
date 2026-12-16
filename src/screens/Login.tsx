import { InstallTip } from '../components/InstallTip';
import { useMemo, useState } from 'react';
import { Seg, Words } from '../components/motion';
import { m } from 'motion/react';
import { t } from '../lib/i18n';
import { LogoMark, MOTTO, Wordmark } from '../brand/Logo';
import { useStore } from '../lib/store';
import { GROUP_CODE } from '../lib/backend/types';
import { WRONG_CODE } from '../lib/backend/codes';

export function Snowfall({ count = 36 }: { count?: number }) {
  const flakes = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: (i * 37) % 100,
        size: 2 + ((i * 7) % 5),
        dur: 7 + ((i * 13) % 9),
        delay: -((i * 17) % 12),
        op: 0.25 + ((i * 11) % 6) / 10
      })),
    [count]
  );
  return (
    <div className="snowfall" aria-hidden>
      {flakes.map((f, i) => (
        <i key={i} style={{ left: `${f.left}%`, width: f.size, height: f.size, opacity: f.op, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s` }} />
      ))}
    </div>
  );
}

export function Login() {
  const backend = useStore((s) => s.backend)!;
  const [mode, setMode] = useState<'in' | 'up'>('up');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [code, setCode] = useState(backend.mode === 'demo' ? GROUP_CODE : '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState('');

  const forgot = async () => {
    setErr('');
    setSent('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr(t('Fill in your email first, then tap “Forgot password?” again.', 'Vul eerst je e-mailadres in en tik dan nog eens op “Wachtwoord vergeten?”.'));
    setBusy(true);
    try {
      await backend.resetPassword(email);
      setSent(t(`If ${email.trim()} has an account, there’s an email with a link to choose a new password (check your spam too). Then sign in here with the new one.`, `Als ${email.trim()} een account heeft, staat er nu een mail met een link om een nieuw wachtwoord te kiezen (kijk ook bij spam). Log daarna hier in met het nieuwe wachtwoord.`));
    } catch (x) {
      const msg = (x as Error).message.replace('Firebase: ', '');
      setErr(/invalid-email/.test(msg) ? t('That email address isn’t right.', 'Dat e-mailadres klopt niet.') : /too-many/.test(msg) ? t('Too many tries, wait a few minutes.', 'Te vaak geprobeerd, wacht een paar minuten.') : msg);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      if (mode === 'up') {
        if (!name.trim()) throw new Error(t('Enter your name so the group knows who you are.', 'Vul je naam in zodat de groep weet wie je bent.'));
        if (password.length < 6) throw new Error(t('Password needs at least 6 characters.', 'Wachtwoord moet minstens 6 tekens hebben.'));
        await backend.signUp(email, password, name, code, Number(birthYear) || undefined);
      } else await backend.signIn(email, password);
    } catch (x) {
      const msg = (x as Error).message.replace('Firebase: ', '');
      setErr(msg === WRONG_CODE ? t('That group code isn’t right. Ask the organiser.', 'Die groepscode klopt niet. Vraag het aan de organisator.') : /invalid-credential|wrong-password|user-not-found/.test(msg) ? t('Email or password is incorrect.', 'E-mail of wachtwoord klopt niet.') : /email-already/.test(msg) ? t('That email already has an account — sign in instead.', 'Dit e-mailadres heeft al een account — log in.') : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="bg-glow" />
      <Snowfall />
      <div className="login-hero">
        <m.div style={{ display: 'inline-block', marginBottom: 18 }} initial={{ opacity: 0, scale: 0.8, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: 'spring', bounce: 0.35, visualDuration: 0.6 }}>
          <LogoMark size={96} />
        </m.div>
        <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
          <Wordmark size={54} />
        </m.div>
        <Words className="motto" as="div" text={MOTTO} />
        <div className="muted small" style={{ marginTop: 6 }}>
          Zettersfeld · Lienz
        </div>
      </div>

      <div className="card" style={{ padding: 18 }}>
        <Seg style={{ marginBottom: 16 }}>
          <button className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')} type="button">
            {t('Join the group', 'Word lid')}
          </button>
          <button className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')} type="button">
            {t('Sign in', 'Inloggen')}
          </button>
        </Seg>
        <InstallTip compact />
        <form onSubmit={submit}>
          {mode === 'up' && (
            <label className="field">
              <span>{t('Your name', 'Je naam')}</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. Marijn', 'bijv. Marijn')} autoComplete="name" />
            </label>
          )}
          <label className="field">
            <span>{t('Email', 'E-mail')}</span>
            <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('you@example.com', 'jij@voorbeeld.nl')} autoComplete="email" />
          </label>
          <label className="field">
            <span>{t('Password', 'Wachtwoord')}</span>
            <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} />
          </label>
          {mode === 'up' && (
            <label className="field">
              <span>{t('Birth year', 'Geboortejaar')}</span>
              <input className="input" type="number" inputMode="numeric" required min={1920} max={new Date().getFullYear()} value={birthYear} onChange={(e) => setBirthYear(e.target.value)} placeholder={t('e.g. 1998', 'bijv. 1998')} autoComplete="bday-year" />
            </label>
          )}
          {mode === 'up' && (
            <label className="field">
              <span>{t('Group code', 'Groepscode')}</span>
              <input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder={t('From the organiser', 'Van de organisator')} autoCapitalize="characters" />
            </label>
          )}
          {mode === 'in' && backend.mode !== 'demo' && (
            <button type="button" className="link-btn small" data-testid="forgot-password" disabled={busy} onClick={() => void forgot()} style={{ background: 'none', border: 0, padding: '0 0 10px', color: 'var(--accent, #7CC4FF)', cursor: 'pointer' }}>
              {t('Forgot password?', 'Wachtwoord vergeten?')}
            </button>
          )}
          {sent && <div className="muted small" style={{ marginBottom: 10 }}>{sent}</div>}
          {err && <div className="error">{err}</div>}
          <button className="btn primary block" disabled={busy} style={{ marginTop: 6 }}>
            {busy ? t('One moment…', 'Even geduld…') : mode === 'up' ? t('Join the group', 'Word lid') : t('Sign in', 'Inloggen')}
          </button>
        </form>
      </div>
      {backend.mode === 'demo' && <div className="demo-note">{t('Demo mode — data stays on this device and 5 friends are simulated. Connect Firebase to go live.', 'Demomodus — data blijft op dit toestel en 5 vrienden worden gesimuleerd. Koppel Firebase om live te gaan.')}</div>}
    </div>
  );
}
