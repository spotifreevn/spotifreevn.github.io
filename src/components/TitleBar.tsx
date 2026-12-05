import type { CSSProperties } from 'react'

/**
 * Draggable strip at the top of the Windows app. Electron draws the native
 * minimize / maximize / close buttons on top of its right side.
 */
export function TitleBar() {
  return <div className="h-8 shrink-0" style={{ WebkitAppRegion: 'drag' } as CSSProperties} />
}
