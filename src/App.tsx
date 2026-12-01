import styles from './App.module.css';
import { SettingsProvider } from './settings.tsx';
import { canDrill, Drill } from './ui/Drill.tsx';
import { History } from './ui/History.tsx';
import { Home } from './ui/Home.tsx';
import { useRoute } from './ui/hooks.ts';
import { Settings } from './ui/Settings.tsx';

function Page() {
  const [section, id] = useRoute();
  if (section === 'drill' && id && canDrill(id)) return <Drill key={id} type={id} />;
  if (section === 'history') return <History />;
  if (section === 'settings') return <Settings />;
  return <Home />;
}

export function App() {
  return (
    <SettingsProvider>
      <div className={styles.page}>
        <header className={styles.topBar}>
          <h1 className={styles.title}>PTE Superior Trainer</h1>
          <nav aria-label="Main" className={styles.nav}>
            <a href="#/">Practice</a>
            <a href="#/history">History</a>
            <a href="#/settings">Settings</a>
          </nav>
        </header>
        <main className={styles.main}>
          <Page />
        </main>
        <footer className={styles.footer}>Not affiliated with Pearson. Scores are estimates, not PTE scores.</footer>
      </div>
    </SettingsProvider>
  );
}
