import type { Transition, Variants } from 'motion/react'

/**
 * ProdSync Global Motion System
 * Restrained Expo-out deceleration curve — strictly GPU-composited properties only.
 */
export const PRODSYNC_EASE = [0.22, 1, 0.36, 1] as const

export const MOTION_DURATIONS = {
  micro: 0.16,
  tab: 0.2,
  modal: 0.26,
  drawer: 0.28,
  page: 0.16,
} as const

export const backdropTransition: Transition = {
  duration: 0.22,
  ease: PRODSYNC_EASE,
}

export const modalPanelVariants: Variants = {
  hidden: {
    opacity: 0,
    scale: 0.97,
    y: 8,
  },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      duration: MOTION_DURATIONS.modal,
      ease: PRODSYNC_EASE,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.98,
    y: 6,
    transition: {
      duration: 0.18,
      ease: PRODSYNC_EASE,
    },
  },
}

export const drawerPanelVariants: Variants = {
  hidden: {
    opacity: 0.94,
    x: '100%',
  },
  visible: {
    opacity: 1,
    x: 0,
    transition: {
      duration: MOTION_DURATIONS.drawer,
      ease: PRODSYNC_EASE,
    },
  },
  exit: {
    opacity: 0.94,
    x: '100%',
    transition: {
      duration: 0.2,
      ease: PRODSYNC_EASE,
    },
  },
}

export const tabContentVariants: Variants = {
  hidden: {
    opacity: 0,
    y: 4,
  },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: MOTION_DURATIONS.tab,
      ease: PRODSYNC_EASE,
    },
  },
}

export const pageSettleVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      duration: MOTION_DURATIONS.page,
      ease: PRODSYNC_EASE,
    },
  },
}
