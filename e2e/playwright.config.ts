import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// E2E sem backend real: o app sobe no Vite apontando para um Supabase falso (127.0.0.1:54399),
// e cada teste intercepta essas chamadas com e2e/fixtures/supabase-mock.ts.
const PORT = 8092;
const BASE_URL = `http://localhost:${PORT}`;
// O Vite precisa subir na raiz do projeto (index.html, vite.config.ts), não em e2e/.
const ROOT = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts$/,
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // E2E_CHANNEL=chrome usa o Chrome instalado, sem baixar o Chromium do Playwright.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, channel: process.env.E2E_CHANNEL || undefined } }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    cwd: ROOT,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      VITE_SUPABASE_URL: "http://127.0.0.1:54399",
      VITE_SUPABASE_PUBLISHABLE_KEY: "e2e-fake-anon-key",
      VITE_SUPABASE_PROJECT_ID: "e2e",
    },
  },
});
