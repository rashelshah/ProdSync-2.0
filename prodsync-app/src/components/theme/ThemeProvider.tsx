/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

type Theme = 'light' | 'dark'
export type AppearancePreference = 'light' | 'dark' | 'system'

interface ThemeContextValue {
  theme: Theme
  appearance: AppearancePreference
  reducedMotion: boolean
  setTheme: (theme: Theme) => void
  setAppearance: (pref: AppearancePreference) => void
  setReducedMotion: (reduced: boolean) => void
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function resolveSystemTheme(): Theme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function getStoredAppearance(): AppearancePreference {
  if (typeof window === 'undefined') return 'light'
  const storedAppearance = window.localStorage.getItem('prodsync.appearance')
  if (storedAppearance === 'light' || storedAppearance === 'dark' || storedAppearance === 'system') {
    return storedAppearance
  }
  const storedTheme = window.localStorage.getItem('prodsync.theme')
  return storedTheme === 'dark' ? 'dark' : 'light'
}

function getStoredReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  return window.localStorage.getItem('prodsync.reduced_motion') === 'true'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearanceState] = useState<AppearancePreference>(getStoredAppearance)
  const [systemTheme, setSystemTheme] = useState<Theme>(resolveSystemTheme)
  const [reducedMotion, setReducedMotionState] = useState<boolean>(getStoredReducedMotion)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystemTheme(media.matches ? 'dark' : 'light')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const theme: Theme = appearance === 'system' ? systemTheme : appearance

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
    window.localStorage.setItem('prodsync.theme', theme)
    window.localStorage.setItem('prodsync.appearance', appearance)
  }, [appearance, theme])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.reducedMotion = reducedMotion ? 'true' : 'false'
    window.localStorage.setItem('prodsync.reduced_motion', String(reducedMotion))
  }, [reducedMotion])

  const setAppearance = useCallback((pref: AppearancePreference) => {
    setAppearanceState(pref)
  }, [])

  const setTheme = useCallback((nextTheme: Theme) => {
    setAppearanceState(nextTheme)
  }, [])

  const setReducedMotion = useCallback((reduced: boolean) => {
    setReducedMotionState(reduced)
  }, [])

  const toggleTheme = useCallback(() => {
    setAppearanceState(theme === 'light' ? 'dark' : 'light')
  }, [theme])

  const value = useMemo<ThemeContextValue>(() => ({
    theme,
    appearance,
    reducedMotion,
    setTheme,
    setAppearance,
    setReducedMotion,
    toggleTheme,
  }), [appearance, reducedMotion, setAppearance, setReducedMotion, setTheme, theme, toggleTheme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)

  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider')
  }

  return context
}
