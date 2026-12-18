import { locale, t, kmh } from '../lib/i18n';
import { weatherIcon, weatherWarnings, type Weather } from '../lib/weather';
import { Icon } from './icons';
import { Modal } from './ui';
import { ago } from '../lib/place';

const hhmm = (ts: number) => new Date(ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

const vis = (m: number) => (m >= 10_000 ? t('clear', 'helder') : m >= 1000 ? `${Math.round(m / 1000)} km` : `${Math.round(m / 50) * 50} m`);

export function warningText(k: 'wind' | 'fog' | 'cold') {
  return {
    wind: t('Strong wind at the top: lifts may stop', 'Harde wind boven: liften kunnen stilgezet worden'),
    fog: t('Poor visibility at the top: stay together', 'Slecht zicht boven: blijf bij elkaar'),
    cold: t('Very cold with the wind: cover your face', 'Erg koud met de wind: bedek je gezicht')
  }[k];
}

/** Weather at the top and at Zettersfeld, snow and the next days. */
export function WeatherSheet({ w, onClose }: { w: Weather; onClose: () => void }) {
  const warns = weatherWarnings(w);
  const day = (d: string) => new Date(d).toLocaleDateString(locale(), { weekday: 'short' });
  return (
    <Modal onClose={onClose}>
      <h3>
        <Icon name={weatherIcon(w.code)} /> {t('Weather & snow', 'Weer en sneeuw')}
      </h3>
      {warns.map((k) => (
        <div key={k} className="weather-warn">
          <Icon name="alert" size={16} /> {warningText(k)}
        </div>
      ))}
      <div className="grid2 statgrid">
        <div className="stat">
          <div className="label">{t('Top · 2,214 m', 'Boven · 2.214 m')}</div>
          <div className="value">
            {Math.round(w.temp)}
            <span className="unit">°C</span>
          </div>
        </div>
        <div className="stat">
          <div className="label">{t('Zettersfeld · 1,811 m', 'Zettersfeld · 1.811 m')}</div>
          <div className="value">
            {Math.round(w.baseTemp)}
            <span className="unit">°C</span>
          </div>
        </div>
        <div className="stat">
          <div className="label">{t('Wind at the top', 'Wind boven')}</div>
          <div className="value">
            {Math.round(w.wind)}
            <span className="unit">
              {kmh()} · {t('gusts', 'stoten')} {Math.round(w.gusts)}
            </span>
          </div>
        </div>
        <div className="stat">
          <div className="label">{t('Visibility', 'Zicht')}</div>
          <div className="value" style={{ fontSize: 22 }}>{vis(w.visibility)}</div>
        </div>
        <div className="stat">
          <div className="label">{t('Snow depth', 'Sneeuwhoogte')}</div>
          <div className="value">
            {w.depth}
            <span className="unit">cm</span>
          </div>
        </div>
        <div className="stat">
          <div className="label">{t('Fresh (24–48 h)', 'Vers (24–48 u)')}</div>
          <div className="value">
            {w.fresh}
            <span className="unit">cm</span>
          </div>
        </div>
      </div>

      <div className="sub" style={{ margin: '16px 0 8px' }}>
        {t('Next days', 'Komende dagen')}
      </div>
      <div className="forecast">
        {w.days.slice(0, 5).map((d, i) => (
          <div key={d.date}>
            <span className="muted small">{i === 0 ? t('Today', 'Vandaag') : day(d.date)}</span>
            <Icon name={weatherIcon(d.code)} size={22} style={{ color: 'var(--accent)' }} />
            <b className="num">
              {Math.round(d.max)}°<span className="muted"> / {Math.round(d.min)}°</span>
            </b>
            <span className="small" style={{ color: d.snow >= 1 ? 'var(--accent)' : 'var(--faint)' }}>{d.snow >= 1 ? `${Math.round(d.snow)} cm` : '–'}</span>
          </div>
        ))}
      </div>
      <div className="muted small" style={{ marginTop: 14 }}>
        {t('Open-Meteo · updated', 'Open-Meteo · bijgewerkt')} {ago(w.at)}
        {Date.now() - w.at > 60 * 60_000 && (
          <span className="stale-note">
            {' · '}
            {t(`last known at ${hhmm(w.at)}, refreshes when there is signal`, `laatst bekend om ${hhmm(w.at)}, ververst zodra er bereik is`)}
          </span>
        )}
      </div>
    </Modal>
  );
}
