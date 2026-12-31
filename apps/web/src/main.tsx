import { initTheme } from '@deploy/ui';
import '@deploy/ui/styles';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

initTheme();
createRoot(document.getElementById('root')!).render(<App />);
