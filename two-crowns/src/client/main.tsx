import '@fontsource/aref-ruqaa/400.css';
import '@fontsource/aref-ruqaa/700.css';
import '@fontsource/amiri/400.css';
import '@fontsource/amiri/700.css';
import '@fontsource/noto-naskh-arabic/400.css';
import '@fontsource/noto-naskh-arabic/600.css';
import '@fontsource/noto-naskh-arabic/700.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { getState, setPrefs } from './store';
import { installNumerals } from './numerals';
import './format';

document.documentElement.classList.toggle('reduce-motion', !getState().prefs.motion);
const root = document.getElementById('root')!;
installNumerals(root);
setPrefs({}); // apply saved preferences (text size, numerals) once
createRoot(root).render(<App />);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}
