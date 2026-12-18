import { useState } from 'react';
import { t } from '../lib/i18n';
import { ls } from '../lib/safeStorage';
import { Icon, type IconName } from './icons';
import { Modal } from './ui';
import { Panel } from './motion';

const KEY = 'mami.tour';
export const tourSeen = () => !!ls.get(KEY);
export const resetTour = () => ls.remove(KEY);

const STEPS: { icon: IconName; title: [string, string]; body: [string, string] }[] = [
  {
    icon: 'ski',
    title: ['Ski: it measures by itself', 'Ski: meet vanzelf'],
    body: [
      'From your first lift Mami records your runs, speed and race times. Phone in your pocket, nothing to press. The weather and lift news are there too.',
      'Vanaf je eerste lift neemt Mami je afdalingen, snelheid en racetijden op. Telefoon in je zak, niets indrukken. Hier zie je ook het weer en liftnieuws.'
    ]
  },
  {
    icon: 'map',
    title: ['Map: where is everyone', 'Kaart: waar is iedereen'],
    body: [
      'See the crew live in 2D or 3D. Tap someone below to follow them, tap a piste or hut for its name, and + to call a meetup.',
      'Zie de crew live in 2D of 3D. Tik onderaan op iemand om te volgen, tik op een piste of hut voor de naam, en op + om af te spreken.'
    ]
  },
  {
    icon: 'trophy',
    title: ['Rankings: who is fastest', 'Ranglijst: wie is het snelst'],
    body: [
      'Top speed, distance, jumps and more, today or the whole trip. Per piste the fastest run wins its crown.',
      'Topsnelheid, afstand, sprongen en meer, vandaag of de hele reis. Per piste krijgt de snelste afdaling de kroon.'
    ]
  },
  {
    icon: 'users',
    title: ['Crew: together', 'Crew: samen'],
    body: [
      'The walkie-talkie, meetups and what happened today. Every evening from 17:00 there’s a summary of the day.',
      'De walkietalkie, afspraken en wat er vandaag gebeurde. Elke avond vanaf 17:00 staat er een overzicht van de dag klaar.'
    ]
  },
  {
    icon: 'user',
    title: ['Me: your trip', 'Ik: jouw reis'],
    body: [
      'Your days, best times, pistes done and achievements. Add a profile photo and set things up in Settings (the gear).',
      'Je dagen, beste tijden, gedane pistes en prestaties. Voeg een profielfoto toe en stel alles in via Instellingen (het tandwiel).'
    ]
  }
];

/** A short welcome after signing in: what each tab is for, in five steps. */
export function Tour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const step = STEPS[i];
  const done = () => {
    ls.set(KEY, '1');
    onClose();
  };
  return (
    <Modal onClose={done}>
      <div className="tour">
        <Panel id={String(i)} index={i}>
          <div className="tour-ico">
            <Icon name={step.icon} size={30} />
          </div>
          <h3 style={{ justifyContent: 'center' }}>{t(...step.title)}</h3>
          <p className="muted">{t(...step.body)}</p>
        </Panel>
        <div className="tour-dots" aria-hidden="true">
          {STEPS.map((_, k) => (
            <i key={k} className={k === i ? 'on' : ''} />
          ))}
        </div>
        <div className="grid2">
          <button className="btn quiet" onClick={done}>
            {t('Skip', 'Overslaan')}
          </button>
          <button className="btn primary" onClick={() => (i < STEPS.length - 1 ? setI(i + 1) : done())}>
            {i < STEPS.length - 1 ? t('Next', 'Volgende') : t('Let’s go', 'Aan de slag')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
