import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LogoMark, MOTTO } from '../brand/Logo';
import { Icon } from '../components/icons';
import { PisteName } from '../components/ui';
import { liftById } from '../data/resort';
import { ACHIEVEMENTS } from '../lib/achievements';
import { fmtKm, fmtRace, pathLength } from '../lib/geo';
import { lifetime } from '../lib/services';
import { useStore } from '../lib/store';

const EVEREST = 8849;
const peppo = liftById.get('steinermandl');
const PEPPO_RIDE = peppo ? pathLength(peppo.path) : 1200;

/** The holiday as a story: tap right for the next card, left to go back. */
export function Wrapped({ onClose }: { onClose: () => void }) {
  const days = useStore((s) => s.days);
  const crew = useStore((s) => s.stats);
  const me = useStore((s) => s.me)!;
  const unlocked = useStore((s) => s.unlocked);
  const st = useMemo(() => lifetime(), [days]);
  const [i, setI] = useState(0);

  const rank = (f: (s: (typeof crew)[number]) => number) => {
    const sorted = crew.filter((s) => f(s) > 0).sort((a, b) => f(b) - f(a));
    const idx = sorted.findIndex((s) => s.uid === me.uid);
    return idx < 0 ? null : { n: idx + 1, of: sorted.length };
  };
  const favPiste = Object.entries(st.pisteCounts).sort((a, b) => b[1] - a[1])[0];
  const favLift = Object.entries(st.liftCounts).sort((a, b) => b[1] - a[1])[0];
  const bestTime = Object.entries(st.bestTimeByPiste ?? {}).sort((a, b) => a[1].ms - b[1].ms)[0];
  const kmRank = rank((s) => s.skiDistance);
  const speedRank = rank((s) => s.maxSpeed);
  const fastestPiste = Object.entries(st.bestByPiste).sort((a, b) => b[1].speed - a[1].speed)[0];

  const slides: { bg: string; body: ReactNode }[] = [
    {
      bg: 'linear-gradient(160deg, #14295C, #050C1E)',
      body: (
        <>
          <LogoMark size={72} />
          <Big>Your Zettersfeld Wrapped</Big>
          <Small>
            {st.days} {st.days === 1 ? 'day' : 'days'} on the mountain · {st.runs} runs
          </Small>
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #1f3a78, #0a1430)',
      body: (
        <>
          <Small>You skied</Small>
          <Huge>
            {fmtKm(st.skiDistance)}
            <Unit>km</Unit>
          </Huge>
          <Small>
            and rode {fmtKm(st.liftDistance)} km of lifts. That’s the Peppo lift {Math.round(st.liftDistance / PEPPO_RIDE)} times over.
          </Small>
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #0f3d4a, #071a26)',
      body: (
        <>
          <Small>Straight down</Small>
          <Huge>
            {Math.round(st.vertical).toLocaleString()}
            <Unit>m</Unit>
          </Huge>
          <Small>{st.vertical >= EVEREST ? `${(st.vertical / EVEREST).toFixed(1)}× Mount Everest` : `${Math.round((st.vertical / EVEREST) * 100)}% of Mount Everest`}</Small>
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #5a1f2e, #1a0a14)',
      body: (
        <>
          <Small>Top speed</Small>
          <Huge>
            {Math.round(st.maxSpeed * 3.6)}
            <Unit>km/h</Unit>
          </Huge>
          {fastestPiste && (
            <Small>
              on <PisteName id={fastestPiste[0]} />
            </Small>
          )}
          {speedRank && <Small>#{speedRank.n} of {speedRank.of} in the crew</Small>}
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #2a2a62, #0b0b25)',
      body: (
        <>
          <Small>Your piste</Small>
          {favPiste ? <PisteName id={favPiste[0]} size="lg" /> : <Big>–</Big>}
          {favPiste && <Small>{favPiste[1]} runs</Small>}
          {favLift && (
            <Small>
              Favourite lift: <b style={{ color: '#fff' }}>{liftById.get(favLift[0])?.name}</b> · {favLift[1]} rides
            </Small>
          )}
          {bestTime && (
            <Small>
              Best race: <PisteName id={bestTime[0]} size="sm" /> in <b style={{ color: '#fff' }}>{fmtRace(bestTime[1].ms)}</b>
            </Small>
          )}
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #14295C, #050C1E)',
      body: (
        <>
          {kmRank && (
            <>
              <Small>In the crew you were</Small>
              <Huge>#{kmRank.n}</Huge>
              <Small>in kilometres, out of {kmRank.of}</Small>
            </>
          )}
          <Small>
            {ACHIEVEMENTS.filter((a) => unlocked[a.id]).length} of {ACHIEVEMENTS.length} achievements
          </Small>
          <Big>{MOTTO}</Big>
        </>
      )
    }
  ];

  useEffect(() => {
    const id = setTimeout(() => setI((n) => Math.min(slides.length - 1, n + 1)), 6000);
    return () => clearTimeout(id);
  }, [i, slides.length]);

  const s = slides[i];
  return (
    <div className="wrapped" style={{ background: s.bg }} onClick={(e) => setI((n) => (e.clientX > window.innerWidth / 3 ? Math.min(slides.length - 1, n + 1) : Math.max(0, n - 1)))}>
      <div className="wrapped-bars">
        {slides.map((_, k) => (
          <i key={k} className={k < i ? 'done' : k === i ? 'now' : ''} />
        ))}
      </div>
      <button
        className="wrapped-close"
        aria-label="Close"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <Icon name="close" size={22} />
      </button>
      <div className="wrapped-body" key={i}>
        {s.body}
      </div>
    </div>
  );
}

const Huge = ({ children }: { children: ReactNode }) => <div className="num wrapped-huge">{children}</div>;
const Big = ({ children }: { children: ReactNode }) => <div className="wrapped-big">{children}</div>;
const Small = ({ children }: { children: ReactNode }) => <div className="wrapped-small">{children}</div>;
const Unit = ({ children }: { children: ReactNode }) => <span className="wrapped-unit">{children}</span>;
