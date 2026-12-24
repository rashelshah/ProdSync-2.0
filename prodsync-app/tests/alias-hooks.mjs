import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const srcDir = fileURLToPath(new URL('../src/', import.meta.url))

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const base = srcDir + specifier.slice(2)
    for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
      if (existsSync(candidate)) return nextResolve(pathToFileURL(candidate).href, context)
    }
  }
  // Backend sources leave out the extension of relative imports.
  if (specifier.startsWith('./') && context.parentURL) {
    const candidate = new URL(`${specifier}.ts`, context.parentURL)
    if (existsSync(candidate)) return nextResolve(candidate.href, context)
  }
  return nextResolve(specifier, context)
}

// Vite fills in import.meta.env; here nothing is set.
export async function load(url, context, nextLoad) {
  // Node strips types but does not read JSX.
  const loaded = url.endsWith('.tsx')
    ? { format: 'module', shortCircuit: true, source: ts.transpile(readFileSync(new URL(url), 'utf8'), { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext }) }
    : await nextLoad(url, context)
  if (!url.includes('/prodsync-app/src/') || !loaded.source?.toString().includes('import.meta.env')) return loaded
  return { ...loaded, source: `import.meta.env ??= {};${loaded.source}` }
}
