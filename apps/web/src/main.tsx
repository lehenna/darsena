import { initFeedback, initLanguage, initTheme, useLanguage } from '@deploy/ui';
import '@deploy/ui/styles';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { es } from './locales/es.ts';

initLanguage({ es });
initTheme();
initFeedback();

// App is created here, so a change of language repaints all of it without losing what is on screen.
function Localized() {
  useLanguage();
  return <App />;
}

createRoot(document.getElementById('root')!).render(<Localized />);
