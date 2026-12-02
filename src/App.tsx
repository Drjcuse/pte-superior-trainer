import { useEffect, useState } from 'react';
import styles from './App.module.css';
import { SettingsProvider } from './settings.tsx';
import { allAttempts } from './storage/db.ts';
import { backupDue, lastBackup } from './storage/local.ts';
import { Analytics } from './ui/Analytics.tsx';
import { Coach, isCoachable } from './ui/Coach.tsx';
import { canDrill, Drill } from './ui/Drill.tsx';
import { History } from './ui/History.tsx';
import { Home } from './ui/Home.tsx';
import { useRoute } from './ui/hooks.ts';
import { MockList } from './ui/mock/MockList.tsx';
import { MockResults } from './ui/mock/MockResults.tsx';
import { MockRunner } from './ui/mock/MockRunner.tsx';
import { Notebook } from './ui/Notebook.tsx';
import { Plan } from './ui/Plan.tsx';
import { Settings } from './ui/Settings.tsx';

function runIdOf(id: string | undefined): number | null {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function Page({ route }: { route: string[] }) {
  const [section, id, sub] = route;
  if (section === 'drill' && id && canDrill(id)) return <Drill key={id} type={id} />;
  if (section === 'mock' && id === 'run' && runIdOf(sub)) return <MockRunner key={sub} runId={runIdOf(sub)!} />;
  if (section === 'mock' && id === 'result' && runIdOf(sub)) return <MockResults key={sub} runId={runIdOf(sub)!} />;
  if (section === 'mock') return <MockList />;
  if (section === 'coach') return <Coach key={id ?? ''} {...(id && isCoachable(id) ? { type: id } : {})} />;
  if (section === 'analytics') return <Analytics />;
  if (section === 'notebook') return <Notebook />;
  if (section === 'plan') return <Plan />;
  if (section === 'history') return <History />;
  if (section === 'settings') return <Settings />;
  return <Home />;
}

/** Weekly reminder to export a backup, once there is something worth backing up. */
function BackupReminder({ hidden, routeKey }: { hidden: boolean; routeKey: string }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    let current = true;
    void allAttempts().then((attempts) => current && setDue(attempts.length > 0 && backupDue(lastBackup(), Date.now())));
    return () => {
      current = false;
    };
  }, [hidden, routeKey]);
  if (!due || hidden) return null;
  return (
    <p className={styles.banner} role="note">
      {lastBackup() ? 'Your last backup is more than a week old.' : 'You have not backed up your progress yet.'} The browser can clear its storage:{' '}
      <a href="#/history">export a backup</a>.
    </p>
  );
}

export function App() {
  const route = useRoute();
  // During a mock there is no way out but Next, as in the test.
  const inMock = route[0] === 'mock' && route[1] === 'run';
  return (
    <SettingsProvider>
      <div className={styles.page}>
        <header className={styles.topBar}>
          <h1 className={styles.title}>PTE Superior Trainer</h1>
          {!inMock && (
            <nav aria-label="Main" className={styles.nav}>
              <a href="#/">Practice</a>
              <a href="#/mock">Mock exams</a>
              <a href="#/coach">Coach</a>
              <a href="#/analytics">Analytics</a>
              <a href="#/plan">Plan</a>
              <a href="#/history">History</a>
              <a href="#/settings">Settings</a>
            </nav>
          )}
        </header>
        <BackupReminder hidden={inMock} routeKey={route.join('/')} />
        <main className={styles.main}>
          <Page route={route} />
        </main>
        <footer className={styles.footer}>Not affiliated with Pearson. Scores are estimates, not PTE scores.</footer>
      </div>
    </SettingsProvider>
  );
}
