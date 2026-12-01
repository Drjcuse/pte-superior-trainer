import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://localhost:4173/pte-superior-trainer/';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL, serviceWorkers: 'allow' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        permissions: ['microphone'],
        launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
      },
    },
    // WebKit has no fake microphone, so it runs everything except the recording test.
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grepInvert: /@microphone/ },
  ],
  webServer: {
    command: 'pnpm preview --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
