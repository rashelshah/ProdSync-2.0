import { useEffect, useSyncExternalStore } from 'react'

let activeLockCount = 0
let savedRootOverflow = ''
let savedBodyOverflow = ''
let savedBodyPaddingRight = ''
let savedContainerOverflow: Array<{ element: HTMLElement; overflowY: string }> = []
const listeners = new Set<() => void>()

function emitChange() {
  for (const listener of listeners) {
    listener()
  }
}

function acquireScrollLock() {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return
  }

  activeLockCount += 1
  if (activeLockCount === 1) {
    const docEl = document.documentElement
    const body = document.body
    const scrollbarWidth = Math.max(0, window.innerWidth - docEl.clientWidth)

    savedRootOverflow = docEl.style.overflow
    savedBodyOverflow = body.style.overflow
    savedBodyPaddingRight = body.style.paddingRight

    docEl.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    if (scrollbarWidth > 0) {
      const computedPadRight = Number.parseFloat(window.getComputedStyle(body).paddingRight || '0') || 0
      body.style.paddingRight = `${computedPadRight + scrollbarWidth}px`
    }

    savedContainerOverflow = []
    const mainContainers = document.querySelectorAll<HTMLElement>('[data-scroll-container="main"]')
    mainContainers.forEach((element) => {
      savedContainerOverflow.push({ element, overflowY: element.style.overflowY })
      element.style.overflowY = 'hidden'
    })
  }
  emitChange()
}

function releaseScrollLock() {
  if (typeof document === 'undefined' || activeLockCount === 0) {
    return
  }

  activeLockCount = Math.max(0, activeLockCount - 1)
  if (activeLockCount === 0) {
    const docEl = document.documentElement
    const body = document.body
    docEl.style.overflow = savedRootOverflow
    body.style.overflow = savedBodyOverflow
    body.style.paddingRight = savedBodyPaddingRight

    for (const entry of savedContainerOverflow) {
      entry.element.style.overflowY = entry.overflowY
    }
    savedContainerOverflow = []
  }
  emitChange()
}

export function useScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) {
      return undefined
    }

    acquireScrollLock()
    return () => {
      releaseScrollLock()
    }
  }, [locked])
}

function subscribe(callback: () => void) {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

export function isModalOpen() {
  return activeLockCount > 0
}

function getServerSnapshot() {
  return false
}

export function useIsModalOpen() {
  return useSyncExternalStore(subscribe, isModalOpen, getServerSnapshot)
}
