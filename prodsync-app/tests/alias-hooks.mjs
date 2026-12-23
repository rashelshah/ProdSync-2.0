import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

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
  const loaded = await nextLoad(url, context)
  if (!url.includes('/prodsync-app/src/') || !loaded.source?.toString().includes('import.meta.env')) return loaded
  return { ...loaded, source: `import.meta.env ??= {};${loaded.source}` }
}
