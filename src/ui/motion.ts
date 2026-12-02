/**
 * Motion that answers what the writer just did.
 * Web Animations only: no classes for Vue to drop on its next
 * patch, no inline style attribute under a strict CSP. Reduced motion turns
 * every one of these off.
 */

const EASE = 'cubic-bezier(.16, 1, .3, 1)'

export function reducedMotion(): boolean {
  return typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** A new part opens the space it needs, then its content settles like ink. */
export function animateNew(el: HTMLElement | null): void {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return
  const h = el.getBoundingClientRect().height
  el.animate([{ blockSize: '0px', overflow: 'clip' }, { blockSize: `${h}px`, overflow: 'clip' }], { duration: 500, easing: EASE })
  el.animate([{ opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'blur(0)', offset: 0.55 }, { opacity: 1, filter: 'none' }], { duration: 700, easing: 'ease-out' })
}

/**
 * Moved parts glide to their new place (FLIP). `measure` before the change,
 * then `play` after the DOM has it. Only parts near the viewport are measured:
 * the rest would animate where nobody sees it. Parts inside containers are
 * measured too, so a part dragged into another column glides there sideways.
 */
export function measureParts(canvas: HTMLElement | null): Map<string, DOMPoint> {
  const out = new Map<string, DOMPoint>()
  if (!canvas || reducedMotion()) return out
  const view = canvas.ownerDocument.defaultView
  const hView = view?.innerHeight ?? 0
  for (const el of canvas.querySelectorAll<HTMLElement>(PARTS)) {
    const r = el.getBoundingClientRect()
    if (r.bottom < -hView || r.top > 2 * hView) continue
    out.set(el.dataset.block!, new DOMPoint(r.left, r.top))
  }
  return out
}

// Top-level parts and the parts of columns, groups and fold-outs; not list items or table cells.
const PARTS = ':scope > [data-block], .pz-column > [data-block], .pz-group > [data-block], .pz-details-body > [data-block]'

export function playParts(canvas: HTMLElement | null, before: Map<string, DOMPoint>): void {
  if (!canvas || before.size === 0) return
  // A part inside a gliding container already moves with it: it glides only by the rest.
  const moved = new Map<HTMLElement, DOMPoint>()
  for (const el of canvas.querySelectorAll<HTMLElement>(PARTS)) {
    const was = before.get(el.dataset.block!)
    if (was === undefined) continue
    const r = el.getBoundingClientRect()
    let dx = was.x - r.left, dy = was.y - r.top
    for (let up = el.parentElement?.closest<HTMLElement>('[data-block]'); up && canvas.contains(up); up = up.parentElement?.closest<HTMLElement>('[data-block]')) {
      const by = moved.get(up)
      if (by) { dx -= by.x; dy -= by.y }
    }
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
    moved.set(el, new DOMPoint(dx, dy))
    // While a part glides it stays above the parts it passes.
    el.animate([{ transform: `translate(${String(dx)}px, ${String(dy)}px)`, zIndex: 7, position: 'relative' }, { transform: 'none', zIndex: 7, position: 'relative' }], { duration: 420, easing: EASE })
  }
}
