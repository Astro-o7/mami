import { Seg } from './motion';
import { t } from '../lib/i18n';
import { store, useStore } from '../lib/store';

/** Which pistes the route planner may send you over (your own setting). */
export function RouteLevel() {
  const max = useStore((s) => s.settings.routeMax);
  const options = [
    [undefined, t('All', 'Alles')],
    ['red', t('No black', 'Geen zwart')],
    ['blue', t('Blue', 'Blauw')]
  ] as const;
  return (
    <Seg>
      {options.map(([v, label]) => (
        <button key={label} className={max === v ? 'on' : ''} aria-pressed={max === v} onClick={() => store.set((s) => ({ settings: { ...s.settings, routeMax: v } }))}>
          {label}
        </button>
      ))}
    </Seg>
  );
}
