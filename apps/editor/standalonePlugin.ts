// Builds the runtime of a downloaded app (QE-7) as one script and one
// stylesheet, and offers them as the module `virtual:standalone-runtime`.
// The editor imports it only when an app is downloaded.

import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';

const ID = 'virtual:standalone-runtime';
const entry = fileURLToPath(new URL('./src/standalone.tsx', import.meta.url));

async function bundle(): Promise<{ js: string; css: string }> {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    plugins: [react()],
    define: { 'process.env.NODE_ENV': '"production"' },
    oxc: { jsx: { development: false } },
    build: { write: false, lib: { entry, formats: ['iife'], name: 'CodeBlocksApp' } },
  });
  const files = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
  let js = '';
  let css = '';
  for (const file of files) {
    if (file.type === 'chunk') js += file.code;
    else if (file.fileName.endsWith('.css')) css += String(file.source);
  }
  return { js, css };
}

export function standaloneRuntime(): Plugin {
  return {
    name: 'standalone-runtime',
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    async load(id) {
      if (id !== `\0${ID}`) return null;
      const { js, css } = await bundle();
      return `export const js = ${JSON.stringify(js)};\nexport const css = ${JSON.stringify(css)};`;
    },
  };
}
