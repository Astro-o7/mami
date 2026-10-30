import { useState } from 'react';
import { t } from '../lib/i18n';
import { Avatar, Modal } from './ui';
import { AVATAR_COLORS } from '../lib/backend/types';
import { publishStats } from '../lib/services';
import { store, useStore } from '../lib/store';

/** Name, map colour and birth year (which decides whether speed shows by default). */
export function EditProfile({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.me)!;
  const backend = useStore((s) => s.backend)!;
  const [name, setName] = useState(me.name);
  const [color, setColor] = useState(me.color);
  const [birthYear, setBirthYear] = useState(me.birthYear ? String(me.birthYear) : '');
  return (
    <Modal onClose={onClose}>
      <h3>{t('Your profile', 'Jouw profiel')}</h3>
      <div className="center" style={{ marginBottom: 14 }}>
        <div style={{ display: 'inline-block' }}>
          <Avatar name={name || '?'} color={color} size="lg" />
        </div>
      </div>
      <label className="field">
        <span>{t('Name', 'Naam')}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('Birth year', 'Geboortejaar')}</span>
        <input className="input" type="number" inputMode="numeric" min={1920} max={new Date().getFullYear()} value={birthYear} onChange={(e) => setBirthYear(e.target.value)} placeholder={t('e.g. 1998', 'bijv. 1998')} />
      </label>
      <div className="field">
        <span>{t('Map colour', 'Kleur op de kaart')}</span>
        <div className="flex" style={{ flexWrap: 'wrap' }}>
          {AVATAR_COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} style={{ width: 38, height: 38, borderRadius: '50%', background: c, border: 0, boxShadow: color === c ? '0 0 0 3px var(--bg), 0 0 0 5px var(--text)' : 'none' }} aria-label={c} />
          ))}
        </div>
      </div>
      <button
        className="btn primary block"
        onClick={async () => {
          const by = Number(birthYear) || undefined;
          await backend.updateProfile({ name: name.trim() || me.name, color, ...(by ? { birthYear: by } : {}) });
          store.set({ me: { ...me, name: name.trim() || me.name, color, birthYear: by ?? me.birthYear } });
          await publishStats();
          onClose();
        }}
      >
        {t('Save', 'Opslaan')}
      </button>
    </Modal>
  );
}
