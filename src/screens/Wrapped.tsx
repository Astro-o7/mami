import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { t, kmh, locale, runsWord } from '../lib/i18n';
import { LogoMark, MOTTO } from '../brand/Logo';
import { Icon } from '../components/icons';
import { PisteName } from '../components/ui';
import { difficultyColor, liftById, pisteById, resort } from '../data/resort';
import { renderPass, sharePicture, tripDrawing } from '../lib/passImage';
import { achievementsFor } from '../lib/achievements';
import { fmtKm, fmtRace, pathLength } from '../lib/geo';
import { lifetime } from '../lib/services';
import { speedOn, useStore } from '../lib/store';
import { hutName, liftBuddies, VOTE_CATS } from '../lib/fun';
import { voteWinners } from '../components/Games';

const EVEREST = 8849;
const peppo = liftById.get('steinermandl');
const PEPPO_RIDE = peppo ? pathLength(peppo.path) : 1200;

/** The holiday as a story: tap right for the next card, left to go back. */
export function Wrapped({ onClose }: { onClose: () => void }) {
  const days = useStore((s) => s.days);
  const crew = useStore((s) => s.stats);
  const me = useStore((s) => s.me)!;
  const fast = useStore(speedOn);
  const unlocked = useStore((s) => s.unlocked);
  const st = useMemo(() => lifetime(), [days]);
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<string | null>(null);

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
  const votes = useStore((s) => s.votes);
  const photos = useStore((s) => s.photos);
  const favHut = Object.entries(st.huts ?? {}).sort((a, b) => b[1] - a[1])[0];
  const titles = useMemo(() => {
    const won: Record<string, number> = {};
    for (const d of new Set(votes.map((v) => v.date))) {
      for (const [cat, w] of Object.entries(voteWinners(votes, d, photos))) if (w?.uid === me.uid) won[cat] = (won[cat] ?? 0) + 1;
    }
    return won;
  }, [votes, photos]);
  const buddy = useMemo(() => {
    const top = [...liftBuddies(crew).entries()].filter(([k]) => k.split('|').includes(me.uid)).sort((a, b) => b[1] - a[1])[0];
    return top && { name: crew.find((c) => c.uid === top[0].split('|').find((u) => u !== me.uid))?.name.split(' ')[0], n: top[1] };
  }, [crew]);

  const allSlides: { bg: string; body: ReactNode; speed?: boolean }[] = [
    {
      bg: 'linear-gradient(160deg, #14295C, #050C1E)',
      body: (
        <>
          <LogoMark size={72} />
          <Big>{t('Your Zettersfeld Wrapped', 'Jouw Zettersfeld Wrapped')}</Big>
          <Small>
            {st.days} {st.days === 1 ? t('day', 'dag') : t('days', 'dagen')} {t('on the mountain', 'op de berg')} · {st.runs} {runsWord(st.runs)}
          </Small>
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #1f3a78, #0a1430)',
      body: (
        <>
          <Small>{t('You skied', 'Je skiede')}</Small>
          <Huge>
            {fmtKm(st.skiDistance)}
            <Unit>km</Unit>
          </Huge>
          <Small>
            {t(`and rode ${fmtKm(st.liftDistance)} km of lifts. That’s the Peppo lift ${Math.round(st.liftDistance / PEPPO_RIDE)} times over.`, `en ging ${fmtKm(st.liftDistance)} km omhoog met liften. Dat is ${Math.round(st.liftDistance / PEPPO_RIDE)} keer de Peppo lift.`)}
          </Small>
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #0f3d4a, #071a26)',
      body: (
        <>
          <Small>{t('Straight down', 'Recht naar beneden')}</Small>
          <Huge>
            {Math.round(st.vertical).toLocaleString(locale())}
            <Unit>m</Unit>
          </Huge>
          <Small>{st.vertical >= EVEREST ? `${(st.vertical / EVEREST).toFixed(1)}× Mount Everest` : `${Math.round((st.vertical / EVEREST) * 100)}% ${t('of Mount Everest', 'van de Mount Everest')}`}</Small>
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #5a1f2e, #1a0a14)',
      speed: true,
      body: (
        <>
          <Small>{t('Top speed', 'Topsnelheid')}</Small>
          <Huge>
            {Math.round(st.maxSpeed * 3.6)}
            <Unit>{kmh()}</Unit>
          </Huge>
          {fastestPiste && (
            <Small>
              {t('on', 'op')} <PisteName id={fastestPiste[0]} />
            </Small>
          )}
          {speedRank && <Small>#{speedRank.n} {t('of', 'van')} {speedRank.of} {t('in the crew', 'in de crew')}</Small>}
        </>
      )
    },
    {
      bg: 'linear-gradient(160deg, #2a2a62, #0b0b25)',
      body: (
        <>
          <Small>{t('Your piste', 'Jouw piste')}</Small>
          {favPiste ? <PisteName id={favPiste[0]} size="lg" /> : <Big>–</Big>}
          {favPiste && <Small>{favPiste[1]} {t('runs', 'keer')}</Small>}
          {favLift && (
            <Small>
              {t('Favourite lift', 'Favoriete lift')}: <b style={{ color: '#fff' }}>{liftById.get(favLift[0])?.name}</b> · {favLift[1]} {t('rides', 'ritten')}
            </Small>
          )}
          {fast && bestTime && (
            <Small>
              {t('Best race', 'Beste race')}: <PisteName id={bestTime[0]} size="sm" /> {t('in', 'in')} <b style={{ color: '#fff' }}>{fmtRace(bestTime[1].ms)}</b>
            </Small>
          )}
        </>
      )
    },
    ...(favHut
      ? [
          {
            bg: 'linear-gradient(160deg, #6b3a1f, #1e0f08)',
            body: (
              <>
                <Small>{t('Your lunch spot', 'Jouw lunchplek')}</Small>
                <Big>{hutName(favHut[0])}</Big>
                <Small>
                  {favHut[1]}× {t('lunch, spotted by the GPS', 'geluncht, gezien door de GPS')}
                </Small>
              </>
            )
          }
        ]
      : []),
    {
      bg: 'linear-gradient(160deg, #3b1f6b, #0f0820)',
      body: (
        <>
          <Small>{t('The fun stuff', 'Het leuke werk')}</Small>
          <Big>
            {Object.values(st.huts ?? {}).reduce((a, b) => a + b, 0)} {t('hut stops', 'keer naar de hut')}
          </Big>
          {fast && (st.air?.best ?? 0) > 0 && (
            <Small>
              {t('Longest airtime', 'Langste airtime')}: <b style={{ color: '#fff' }}>{((st.air?.best ?? 0) / 1000).toFixed(2)} s</b> ({st.air?.count} {t('jumps', 'sprongen')})
            </Small>
          )}
          {buddy && (
            <Small>
              {t('Lift buddy', 'Liftmaatje')}: <b style={{ color: '#fff' }}>{buddy.name}</b> · {buddy.n} {t('rides together', 'ritten samen')}
            </Small>
          )}
          {VOTE_CATS.filter((c) => titles[c.id]).map((c) => (
            <Small key={c.id}>
              {t(...c.title)}: <b style={{ color: '#fff' }}>{titles[c.id]}×</b>
            </Small>
          ))}
        </>
      )
    },
    ...(photos.length
      ? [
          {
            bg: 'linear-gradient(160deg, #0f3d4a, #050c1e)',
            body: (
              <>
                <Small>{t('The crew in pictures', 'De crew in beeld')}</Small>
                <div className="wrapped-photos">
                  {photos.slice(0, 6).map((p) => (
                    <img key={p.id} src={p.data} alt="" />
                  ))}
                </div>
                <Small>
                  {photos.length} {photos.length === 1 ? t('photo', 'foto') : t('photos', 'foto’s')}
                </Small>
              </>
            )
          }
        ]
      : []),
    {
      bg: 'linear-gradient(160deg, #14295C, #050C1E)',
      body: (
        <>
          {kmRank && (
            <>
              <Small>{t('In the crew you were', 'In de crew was je')}</Small>
              <Huge>#{kmRank.n}</Huge>
              <Small>{t(`in kilometres, out of ${kmRank.of}`, `in kilometers, van de ${kmRank.of}`)}</Small>
            </>
          )}
          <Small>
            {achievementsFor(fast).filter((a) => unlocked[a.id]).length} {t('of', 'van')} {achievementsFor(fast).length} {t('achievements', 'prestaties')}
          </Small>
          <Big>{MOTTO}</Big>
        </>
      )
    }
  ];

  const slides = allSlides.filter((x) => fast || !x.speed);

  useEffect(() => {
    const id = setTimeout(() => setI((n) => Math.min(slides.length - 1, n + 1)), 6000);
    return () => clearTimeout(id);
  }, [i, slides.length]);

  const s = slides[i];
  const shareWeek = async () => {
    setBusy(true);
    try {
      const first = Object.keys(days).sort()[0];
      const range = first ? `${new Date(first).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })} – ${new Date().toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}` : '';
      const fav = favPiste ? pisteById.get(favPiste[0]) : undefined;
      const blob = await renderPass({
        eyebrow: 'Mami · Zettersfeld Wrapped',
        date: range,
        name: me.name,
        footer: 'mami-tracker.vercel.app',
        stats: [
          [t('Skied', 'Geskied'), fmtKm(st.skiDistance), 'km'],
          [t('Vertical', 'Hoogtemeters'), Math.round(st.vertical).toLocaleString(locale()), 'm'],
          fast ? [t('Top', 'Top'), String(Math.round(st.maxSpeed * 3.6)), kmh()] : [t('Days', 'Dagen'), String(st.days)],
          [runsWord(st.runs).replace(/^./, (c) => c.toUpperCase()), String(st.runs)],
          fast ? [t('Days', 'Dagen'), String(st.days)] : [t('Lift rides', 'Liftritten'), String(Object.values(st.liftCounts).reduce((a, b) => a + b, 0))],
          [t('Favourite piste', 'Favoriete piste'), fav ? String(fav.label ?? fav.number) : '–', fav ? `${favPiste![1]}×` : undefined],
        ],
        drawing: tripDrawing(resort.pistes, resort.lifts, st.pisteCounts, st.liftCounts, (d) => difficultyColor[d as keyof typeof difficultyColor] ?? '#93a3bd'),
      });
      const how = await sharePicture(blob, 'mami-wrapped.png', t('My week on Zettersfeld', 'Mijn week op Zettersfeld'));
      if (how === 'unsupported') setShown(URL.createObjectURL(blob));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wrapped" style={{ background: s.bg }} onClick={(e) => setI((n) => (e.clientX > window.innerWidth / 3 ? Math.min(slides.length - 1, n + 1) : Math.max(0, n - 1)))}>
      <div className="wrapped-bars">
        {slides.map((_, k) => (
          <i key={k} className={k < i ? 'done' : k === i ? 'now' : ''} />
        ))}
      </div>
      <button
        className="wrapped-close"
        aria-label={t('Close', 'Sluiten')}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <Icon name="close" size={22} />
      </button>
      <button
        className="wrapped-close wrapped-share"
        aria-label={t('Share your week', 'Deel je week')}
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          void shareWeek();
        }}
      >
        <Icon name="share" size={20} />
      </button>
      {shown && (
        <div className="wrapped-picture" onClick={(e) => (e.stopPropagation(), setShown(null))}>
          <img src={shown} alt={t('Your week as a picture', 'Je week als plaatje')} />
          <span>{t('Press and hold to save or send. Tap to close.', 'Houd ingedrukt om te bewaren of te versturen. Tik om te sluiten.')}</span>
        </div>
      )}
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
