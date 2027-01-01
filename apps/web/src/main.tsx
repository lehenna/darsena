import { initLanguage, initTheme } from '@deploy/ui';
import '@deploy/ui/styles';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { es } from './locales/es.ts';

initLanguage({ es });
initTheme();
createRoot(document.getElementById('root')!).render(<App />);
