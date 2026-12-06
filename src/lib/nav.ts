/**
 * Lets code outside React components (the player) open a page.
 * App registers the router's navigate function and keeps the current path here.
 */
type Go = (to: string, options?: { state?: unknown; replace?: boolean }) => void

let go: Go | null = null
let path = '/'

export const setNavigator = (fn: Go) => {
  go = fn
}
export const setCurrentPath = (p: string) => {
  path = p
}
export const currentPath = () => path
export const navigateTo: Go = (to, options) => go?.(to, options)
