import type { Plugin } from 'vite';
import fs from 'node:fs';
import crypto from 'node:crypto';

/** Only our explicitly configured local program may be executed in the extension. */
export function localGemmaRuntime(): Plugin {
  return {
    name: 'startly-local-gemma-runtime',
    enforce: 'pre',
    buildStart() {
      const metadata = JSON.parse(fs.readFileSync(new URL('./gemma-assets.json', import.meta.url), 'utf8'));
      const bytes = fs.readFileSync(new URL('../public/ai/gemma3-1b/model.wasm', import.meta.url));
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== metadata.programSha256) {
        this.error('Gemma local program is missing or does not match the reviewed asset hash.');
      }
    },
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('/@mlc-ai/web-llm/lib/index.js')) return;
      const ast = this.parse(code);
      for (const statement of ast.body) {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
        if (declaration?.type !== 'VariableDeclaration') continue;
        for (const variable of declaration.declarations) {
          if (variable.id.type === 'Identifier' && variable.id.name === 'prebuiltAppConfig' && variable.init) {
            const range = variable.init as typeof variable.init & { start: number; end: number };
            return {
              code: code.slice(0, range.start) + '{ cacheBackend: "cache", model_list: [] }' + code.slice(range.end),
              map: null,
            };
          }
        }
      }
      this.error('WebLLM preset layout changed. Refusing to bundle remote executable presets.');
    },
  };
}
