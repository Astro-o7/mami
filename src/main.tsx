import { startTheme } from './lib/theme';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { domMax, LazyMotion, MotionConfig } from 'motion/react';
import { boot } from './lib/services';
import { useStore } from './lib/store';
import { isIosApp } from './lib/power';
import '@fontsource-variable/inter-tight';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-ext-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-ext-700.css';
import './styles.css';

void boot();
startTheme();
// only in the iOS app, and only does anything when the simulator test runner asks for it
if (isIosApp()) void import('./lib/selftest').then((m) => m.maybeRunSelfTest());

/** Remounts the app when the language changes so every string is re-read. */
function Root() {
  const lang = useStore((s) => s.settings.lang);
  document.documentElement.lang = lang;
  return <App key={lang} />;
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Motion: loaded with the features the app uses (incl. drag), and it follows the phone's reduced-motion setting */}
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user">
        <Root />
      </MotionConfig>
    </LazyMotion>
  </StrictMode>
);
