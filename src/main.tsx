import { render } from 'preact';
import { App } from './app/App';
import { Store } from './app/store';
import { showUpdateBanner, watchForUpdate } from './lib/swUpdate';
import './styles/tokens.css';
import './styles/app.css';
import './styles/print.css';

async function boot() {
  const root = document.getElementById('app')!;
  try {
    const store = await Store.init();
    root.textContent = '';
    render(<App store={store} />, root);
  } catch (err) {
    root.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'fatal';
    p.textContent = `Stockroom could not open its local database (${err instanceof Error ? err.message : 'unknown error'}). Private browsing modes sometimes block it. Open the app in a normal window.`;
    root.append(p);
  }
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    const base = import.meta.env.BASE_URL;
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base })
      .then((registration) =>
        watchForUpdate(navigator.serviceWorker, registration, () => showUpdateBanner(document)),
      )
      .catch(() => {
        /* offline support is an enhancement; the app still works without it */
      });
  }
}

void boot();
