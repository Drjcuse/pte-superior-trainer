import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://localhost:4173/pte-superior-trainer/';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  // Drills serve items in id order in tests (unseen items are shuffled in normal use).
  use: {
    baseURL,
    serviceWorkers: 'allow',
    storageState: { cookies: [], origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: 'pte-superior-trainer.test', value: 'id-order' }] }] },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        permissions: ['microphone'],
        launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
      },
      grepInvert: /@whisper/,
    },
    // WebKit has no fake microphone, so it runs everything except the recording tests.
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grepInvert: /@microphone|@whisper/ },
    // Real speech recognition, with a speech file as the microphone. It downloads the model
    // from Hugging Face, so it runs on request (pnpm e2e:whisper), not in CI.
    ...(process.env.WHISPER
      ? [
          {
            name: 'whisper',
            grep: /@whisper/,
            timeout: 300_000,
            use: {
              ...devices['Desktop Chrome'],
              permissions: ['microphone'],
              launchOptions: {
                args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-audio-capture=tests/fixtures/speech.wav'],
              },
            },
          },
        ]
      : []),
  ],
  webServer: {
    command: 'pnpm preview --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
