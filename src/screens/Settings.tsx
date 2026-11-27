import { useState } from 'preact/hooks';
import { cue } from '../app/feedback';
import { href, navigate } from '../app/router';
import type { Store } from '../app/store';
import { Button, Dialog, usePage } from '../ui/parts';

export function SettingsScreen({ store }: { store: Store }) {
  usePage('Settings');
  const s = store.settings;
  const [confirm, setConfirm] = useState(false);
  return (
    <div class="screen narrow">
      <h1>Settings</h1>
      <section class="panel">
        <h2>This phone</h2>
        <label class="field">
          <span>Your name (shown to the lead when counts are merged)</span>
          <input
            value={s.counterName}
            maxLength={40}
            autoComplete="off"
            placeholder={store.counterName}
            onChange={(e) =>
              void store.updateSettings({
                counterName: (e.target as HTMLInputElement).value.trim(),
              })
            }
            data-testid="counter-name"
          />
        </label>
        <p class="muted small">
          Device id <code>{store.deviceId}</code>. It is generated once and never leaves the count
          files you export.
        </p>
      </section>
      <section class="panel">
        <h2>Feedback</h2>
        <label class="check">
          <input
            type="checkbox"
            checked={s.sound}
            onChange={(e) => {
              const sound = (e.target as HTMLInputElement).checked;
              void store.updateSettings({ sound });
              if (sound) cue('ok', { sound: true, haptics: false });
            }}
          />
          <span>Beep on scan (low tone for errors)</span>
        </label>
        <label class="check">
          <input
            type="checkbox"
            checked={s.haptics}
            onChange={(e) => {
              const haptics = (e.target as HTMLInputElement).checked;
              void store.updateSettings({ haptics });
              if (haptics) cue('ok', { sound: false, haptics: true });
            }}
          />
          <span>Vibrate on scan (phones that support it)</span>
        </label>
        <label class="field">
          <span>Theme</span>
          <select
            value={s.theme}
            onChange={(e) =>
              void store.updateSettings({
                theme: (e.target as HTMLSelectElement).value as typeof s.theme,
              })
            }
          >
            <option value="system">Match the device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </section>
      <section class="panel">
        <h2>Your data</h2>
        <p>
          Everything is stored in this browser on this device (IndexedDB). There is no account and
          no server, and nothing is uploaded. Clearing site data erases it, so export your count
          file when you finish.
        </p>
        <Button variant="danger" icon="trash" class="btn-block" onClick={() => setConfirm(true)}>
          Erase all data on this phone
        </Button>
      </section>
      <p class="muted small">Stockroom 0.1 · portfolio build · demo data is synthetic.</p>
      {confirm && (
        <Dialog title="Erase everything?" onClose={() => setConfirm(false)}>
          <p>
            All stock-takes and counts on this phone will be deleted. Files you exported are not
            affected. This cannot be undone.
          </p>
          <div class="stack">
            <Button
              variant="danger"
              class="btn-block"
              onClick={async () => {
                for (const x of [...store.sessions]) await store.deleteSession(x.id);
                setConfirm(false);
                navigate(href());
              }}
            >
              Erase all
            </Button>
            <Button class="btn-block" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
