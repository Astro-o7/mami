import { useMemo, useState } from 'react';
import { LogoMark, MOTTO, Wordmark } from '../brand/Logo';
import { useStore } from '../lib/store';
import { GROUP_CODE } from '../lib/backend/types';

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
  const [code, setCode] = useState(backend.mode === 'demo' ? GROUP_CODE : '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      if (mode === 'up') {
        if (!name.trim()) throw new Error('Enter your name so the group knows who you are.');
        if (password.length < 6) throw new Error('Password needs at least 6 characters.');
        await backend.signUp(email, password, name, code);
      } else await backend.signIn(email, password);
    } catch (x) {
      const msg = (x as Error).message.replace('Firebase: ', '');
      setErr(/invalid-credential|wrong-password|user-not-found/.test(msg) ? 'Email or password is incorrect.' : /email-already/.test(msg) ? 'That email already has an account — sign in instead.' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="bg-glow" />
      <Snowfall />
      <div className="login-hero">
        <div style={{ display: 'inline-block', marginBottom: 18 }}>
          <LogoMark size={96} />
        </div>
        <div>
          <Wordmark size={54} />
        </div>
        <div className="motto">{MOTTO}</div>
        <div className="muted small" style={{ marginTop: 6 }}>
          Zettersfeld · Lienz
        </div>
      </div>

      <div className="card" style={{ padding: 18 }}>
        <div className="seg" style={{ marginBottom: 16 }}>
          <button className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')} type="button">
            Join the group
          </button>
          <button className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')} type="button">
            Sign in
          </button>
        </div>
        <form onSubmit={submit}>
          {mode === 'up' && (
            <label className="field">
              <span>Your name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Marijn" autoComplete="name" />
            </label>
          )}
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
          </label>
          <label className="field">
            <span>Password</span>
            <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} />
          </label>
          {mode === 'up' && (
            <label className="field">
              <span>Group code</span>
              <input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="From the organiser" autoCapitalize="characters" />
            </label>
          )}
          {err && <div className="error">{err}</div>}
          <button className="btn primary block" disabled={busy} style={{ marginTop: 6 }}>
            {busy ? 'One moment…' : mode === 'up' ? 'Join the group' : 'Sign in'}
          </button>
        </form>
      </div>
      {backend.mode === 'demo' && <div className="demo-note">Demo mode — data stays on this device and 49 friends are simulated. Connect Firebase to go live.</div>}
    </div>
  );
}
