import { useEffect, useState } from 'preact/hooks';
import { Logo } from '../ui/Logo';
import { Icon, type IconName } from '../ui/Icon';
import { Empty, sessionHref } from '../ui/parts';
import { Count } from '../screens/Count';
import { Dashboard } from '../screens/Dashboard';
import { Home } from '../screens/Home';
import { Labels } from '../screens/Labels';
import { NewSession } from '../screens/NewSession';
import { Recount } from '../screens/Recount';
import { Report } from '../screens/Report';
import { SettingsScreen } from '../screens/Settings';
import { Sync } from '../screens/Sync';
import { href, useRoute, type Route } from './router';
import { useStore, type Store } from './store';

function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export function App({ store }: { store: Store }) {
  useStore(store);
  const route = useRoute();
  const online = useOnline();
  const theme = store.settings.theme;

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
  }, [theme]);

  const [p0, p1] = route.parts;
  const inSession = p0 === 's' && !!p1;

  return (
    <div class="shell">
      <a class="skip" href="#main">
        Skip to content
      </a>
      <header class="app-header">
        <a class="brand" href={href()} aria-label="Stockroom home">
          <Logo size={30} />
          <span>Stockroom</span>
        </a>
        <div class="header-end">
          {!online && <span class="badge badge-warn">Offline</span>}
          {inSession && store.active && <span class="session-chip">{store.active.def.name}</span>}
          <a class="icon-btn" href={href('settings')} aria-label="Settings">
            <Icon name="settings" />
          </a>
        </div>
      </header>
      {store.persistError && (
        <div class="banner banner-bad" role="alert">
          Could not save to this device: {store.persistError}. Export your counts now.
        </div>
      )}
      <main id="main" class={inSession ? 'with-nav' : ''} tabIndex={-1}>
        {inSession ? (
          <SessionShell store={store} id={p1!} route={route} />
        ) : p0 === 'new' ? (
          <NewSession store={store} />
        ) : p0 === 'settings' ? (
          <SettingsScreen store={store} />
        ) : (
          <Home store={store} />
        )}
      </main>
    </div>
  );
}

const TABS: { key: string; label: string; icon: IconName }[] = [
  { key: '', label: 'Overview', icon: 'home' },
  { key: 'count', label: 'Count', icon: 'scan' },
  { key: 'report', label: 'Variance', icon: 'list' },
  { key: 'sync', label: 'Merge', icon: 'merge' },
];

function SessionShell({ store, id, route }: { store: Store; id: string; route: Route }) {
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>(
    store.active?.def.id === id ? 'ready' : 'loading',
  );
  const sub = route.parts[2] ?? '';
  useEffect(() => window.scrollTo(0, 0), [sub, id]);
  useEffect(() => {
    let live = true;
    void store.openSession(id).then((ok) => live && setState(ok ? 'ready' : 'missing'));
    return () => {
      live = false;
    };
  }, [store, id]);

  if (state === 'missing') {
    return (
      <Empty icon="alert" title="Stock-take not found">
        It may have been deleted from this device. <a href={href()}>Back to all stock-takes</a>
      </Empty>
    );
  }
  if (state === 'loading' || !store.active || store.active.def.id !== id)
    return <p class="muted pad">Loading stock-take…</p>;

  let screen;
  switch (sub) {
    case 'count':
      screen = <Count store={store} query={route.query} />;
      break;
    case 'recount':
      screen = <Recount store={store} />;
      break;
    case 'report':
      screen = <Report store={store} />;
      break;
    case 'sync':
      screen = <Sync store={store} />;
      break;
    case 'labels':
      screen = <Labels store={store} />;
      break;
    default:
      screen = <Dashboard store={store} />;
  }
  const activeTab = sub === 'recount' ? 'report' : sub === 'labels' ? '' : sub;
  const conflicts = store.view?.conflicts.length ?? 0;
  return (
    <>
      <div class="screen" key={sub}>
        {screen}
      </div>
      <nav class="tabbar" aria-label="Stock-take sections">
        {TABS.map((t) => (
          <a
            key={t.key}
            href={sessionHref(id, ...(t.key ? [t.key] : []))}
            class={activeTab === t.key ? 'tab tab-active' : 'tab'}
            aria-current={activeTab === t.key ? 'page' : undefined}
          >
            <Icon name={t.icon} />
            <span>{t.label}</span>
            {t.key === 'sync' && conflicts > 0 && (
              <span class="tab-dot" aria-label={`${conflicts} to review`}>
                {conflicts}
              </span>
            )}
          </a>
        ))}
      </nav>
    </>
  );
}
