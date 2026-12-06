import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** Widths of the side columns on computers, dragged by the user and remembered. */

export const SIDEBAR = { def: 300, min: 240, max: 480, collapsed: 76, /** Narrower than this snaps to icons only. */ snap: 180 }
export const PANEL = { def: 340, min: 280, max: 520 }

interface LayoutState {
  sidebarWidth: number
  sidebarCollapsed: boolean
  panelWidth: number
}

export const useLayout = create<LayoutState>()(
  persist((): LayoutState => ({ sidebarWidth: SIDEBAR.def, sidebarCollapsed: false, panelWidth: PANEL.def }), { name: 'spotifree-layout' }),
)

const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(Math.max(v, lo), Math.max(lo, hi)))

/** The middle (page content) never gets narrower than this when a side column grows. */
const MIN_MAIN = 680

/** How much a column can still grow: the room the middle has beyond MIN_MAIN. */
function room() {
  const main = document.getElementById('main')
  return main ? main.getBoundingClientRect().width - MIN_MAIN : Infinity
}

export const clampSidebar = (w: number) => {
  const s = useLayout.getState()
  const now = s.sidebarCollapsed ? SIDEBAR.collapsed : s.sidebarWidth
  return clamp(w, SIDEBAR.min, Math.min(SIDEBAR.max, now + room()))
}
export const clampPanel = (w: number) => clamp(w, PANEL.min, Math.min(PANEL.max, useLayout.getState().panelWidth + room()))

/** Drag result for the library column: very narrow snaps to the icon-only bar. */
export function resizeSidebar(w: number, startWidth: number) {
  if (w < SIDEBAR.snap)
    // Folded to icons: opening it again brings back the width from before this drag.
    useLayout.setState({ sidebarCollapsed: true, ...(startWidth >= SIDEBAR.min ? { sidebarWidth: clampSidebar(startWidth) } : {}) })
  else useLayout.setState({ sidebarCollapsed: false, sidebarWidth: clampSidebar(w) })
}

export function toggleSidebar() {
  useLayout.setState((s) => ({ sidebarCollapsed: !s.sidebarCollapsed, sidebarWidth: clampSidebar(s.sidebarWidth) }))
}

const largeQuery = matchMedia('(min-width: 1024px)')

/** Screens wide enough (1024px+) for the full library column; narrower ones always show icons. */
export function useLargeScreen() {
  return useSyncExternalStore(
    (cb) => {
      largeQuery.addEventListener('change', cb)
      return () => largeQuery.removeEventListener('change', cb)
    },
    () => largeQuery.matches,
  )
}

/** The library column shows titles (not just icons). */
export function useSidebarWide() {
  const large = useLargeScreen()
  const collapsed = useLayout((s) => s.sidebarCollapsed)
  return large && !collapsed
}
