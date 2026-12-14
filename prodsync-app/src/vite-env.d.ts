/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_API_BASE_URL?: string
  readonly VITE_MAPBOX_PUBLIC_TOKEN?: string
  readonly VITE_MAPBOX_STYLE_URL?: string
  readonly VITE_CARTO_BASEMAP_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
