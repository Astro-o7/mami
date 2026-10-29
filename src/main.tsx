import { startTheme } from './lib/theme';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { boot } from './lib/services';
import { useStore } from './lib/store';
import './styles.css';

void boot();
startTheme();

/** Remounts the app when the language changes so every string is re-read. */
function Root() {
  const lang = useStore((s) => s.settings.lang);
  document.documentElement.lang = lang;
  return <App key={lang} />;
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>
);
