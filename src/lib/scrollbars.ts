/**
 * Our scrollbars (styles in index.css) react to two marks set here, on the scrolling panels:
 * - `data-reach`: the pointer is over the panel, so its scrollbar fills in;
 * - `data-scrolling`: it is scrolling, so its scrollbar lights up (taken off a moment after).
 * Chrome doesn't redraw a scrollbar when its panel's :hover changes, but it does for these.
 */
let started = false

const scrolls = (el: Element) => {
  if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) return false
  const { overflowX, overflowY } = getComputedStyle(el)
  return /auto|scroll/.test(overflowY + overflowX)
}

export function startScrollbars() {
  if (started || typeof document === 'undefined') return
  started = true

  const timers = new Map<Element, ReturnType<typeof setTimeout>>()
  const onScroll = (e: Event) => {
    const el = e.target instanceof Element ? e.target : document.documentElement
    const timer = timers.get(el)
    if (timer) clearTimeout(timer)
    else el.setAttribute('data-scrolling', '')
    timers.set(
      el,
      setTimeout(() => {
        el.removeAttribute('data-scrolling')
        timers.delete(el)
      }, 700),
    )
  }
  // Scroll events don't bubble, but they can be caught on the way down.
  document.addEventListener('scroll', onScroll, { capture: true, passive: true })

  let reached = new Set<Element>()
  const onOver = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return
    const now = new Set<Element>()
    for (let el = e.target instanceof Element ? e.target : null; el && el !== document.body; el = el.parentElement)
      if (reached.has(el) || scrolls(el)) now.add(el)
    for (const el of reached) if (!now.has(el)) el.removeAttribute('data-reach')
    for (const el of now) if (!reached.has(el)) el.setAttribute('data-reach', '')
    reached = now
  }
  document.addEventListener('pointerover', onOver, { passive: true })
  document.documentElement.addEventListener('pointerleave', () => {
    for (const el of reached) el.removeAttribute('data-reach')
    reached = new Set()
  })
}
