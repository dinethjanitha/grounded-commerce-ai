import { defineConfig, devices } from '@playwright/test';
export default defineConfig({ testDir:'./tests/e2e', testMatch:'widget-foundation.spec.ts', fullyParallel:true, reporter:'dot', use:{baseURL:'http://127.0.0.1:4175'}, projects:[{name:'chromium',use:{...devices['Desktop Chrome']}},{name:'mobile-chrome',use:{...devices['Pixel 7']}}] });
