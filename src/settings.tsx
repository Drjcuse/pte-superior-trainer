import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { defaultConfig, type AppConfig } from './config.ts';

const STORAGE_KEY = 'pte-superior-trainer.settings';

function load(): AppConfig {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<AppConfig>;
    return {
      ...defaultConfig,
      ...saved,
      silence: { ...defaultConfig.silence, ...saved.silence },
      fluency: { ...defaultConfig.fluency, ...saved.fluency },
      spellingVariants: { ...defaultConfig.spellingVariants, ...saved.spellingVariants },
      heuristics: { ...defaultConfig.heuristics, ...saved.heuristics },
      calibrationOffset: { ...defaultConfig.calibrationOffset, ...saved.calibrationOffset },
    };
  } catch {
    return defaultConfig;
  }
}

interface Settings {
  config: AppConfig;
  update(change: Partial<AppConfig>): void;
  reset(): void;
}

const SettingsContext = createContext<Settings | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState(load);
  const update = useCallback((change: Partial<AppConfig>) => {
    setConfig((current) => {
      const next = { ...current, ...change };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const reset = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setConfig(defaultConfig);
  }, []);
  const value = useMemo(() => ({ config, update, reset }), [config, update, reset]);
  return <SettingsContext value={value}>{children}</SettingsContext>;
}

export function useSettings(): Settings {
  const settings = useContext(SettingsContext);
  if (!settings) throw new Error('useSettings must be used inside SettingsProvider');
  return settings;
}

export function useConfig(): AppConfig {
  return useSettings().config;
}
