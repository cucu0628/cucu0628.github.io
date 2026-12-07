import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// The home workspace's master layout: slot `a` is the master, `b` and `c` the stack.
export const AREAS = ['a', 'b', 'c']

const DESKTOP = '(min-width: 900px) and (pointer: fine)'
const POP = 'cubic-bezier(0.05, 0.9, 0.1, 1.05)'
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom

// The window in hand shrinks a touch, as if lifted off the tiling.
const LIFT = 0.97

// How far into a window a gap's grab area reaches (Hyprland's extend_border_grab_area).
const GRAB = 6

// Hyprland on the home workspace, desktop only. Drag a window and drop it on
// another to swap them (movewindow), drag the gap between windows to change
// the split (resize_on_border). Windows slide into their new tiles the way
// Hyprland animates them: from the old box, stretched, with the popin curve.
export function useTiling(ids) {
  const ref = useRef(null)
  const [order, setOrder] = useState(ids)
  const before = useRef(null)

  // FLIP: windows that changed tile glide from where they were.
  useLayoutEffect(() => {
    const from = before.current
    const ws = ref.current
    if (!from || !ws) return
    before.current = null
    for (const [id, r] of from) {
      const el = ws.querySelector(`[data-tile="${id}"]`)
      const now = el.getBoundingClientRect()
      const dx = r.left - now.left
      const dy = r.top - now.top
      const sx = r.width / now.width
      const sy = r.height / now.height
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue
      el.setAttribute('data-landing', '')
      el.animate(
        [
          { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
          { transformOrigin: '0 0', transform: 'none' },
        ],
        { duration: 520, easing: POP },
      ).finished.then(
        () => el.removeAttribute('data-landing'),
        () => el.removeAttribute('data-landing'),
      )
    }
  }, [order])

  useEffect(() => {
    const ws = ref.current
    if (!ws) return
    const desktop = window.matchMedia(DESKTOP)
    let drag = null
    let resize = null

    const tile = (area) => ws.querySelector(`[data-area="${area}"]`)
    const tiles = () => [...ws.querySelectorAll('[data-tile]')]

    // Which gap is under the pointer: `col` between the master and the stack,
    // `row` between the two stack windows.
    const gapAt = (x, y) => {
      const [a, b, c] = AREAS.map((k) => tile(k).getBoundingClientRect())
      if (y >= a.top && y <= a.bottom && x > a.right - GRAB && x < b.left + GRAB) return 'col'
      if (x >= b.left && x <= b.right && y > b.bottom - GRAB && y < c.top + GRAB) return 'row'
      return null
    }

    const touched = () => {
      // the opening popin holds `transform` with its fill; drop it so drags show
      for (const t of tiles()) t.style.animation = 'none'
      ws.setAttribute('data-touched', '')
    }

    const setDrop = (el) => {
      if (drag.target === el) return
      drag.target?.removeAttribute('data-drop')
      el?.setAttribute('data-drop', '')
      drag.target = el
    }

    const onDown = (e) => {
      if (!desktop.matches || e.button !== 0 || drag || resize) return
      const gap = gapAt(e.clientX, e.clientY)
      if (gap) {
        e.preventDefault()
        const r = ws.getBoundingClientRect()
        const b = tile('b').getBoundingClientRect()
        const c = tile('c').getBoundingClientRect()
        resize = { gap, r, b, c, gapPx: c.top - b.bottom }
        ws.setPointerCapture(e.pointerId)
        ws.setAttribute('data-resizing', gap)
        touched()
        return
      }
      const win = e.target.closest('[data-tile]')
      if (!win || e.target.closest('a, button, input, textarea, select, summary, label')) return
      e.preventDefault() // no text selection while dragging
      drag = { win, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, live: false, target: null }
      ws.setPointerCapture(e.pointerId)
    }

    const onMove = (e) => {
      if (resize) {
        const { gap, r, b, c, gapPx } = resize
        const [p1, p2, f] =
          gap === 'col'
            ? ['--mfact', '--sfact', clamp((e.clientX - r.left - gapPx / 2) / (r.width - gapPx), 0.34, 0.76)]
            : ['--top', '--bottom', clamp((e.clientY - b.top - gapPx / 2) / (c.bottom - b.top - gapPx), 0.25, 0.75)]
        const prev = [ws.style.getPropertyValue(p1), ws.style.getPropertyValue(p2)]
        // fr × 100: a grid treats flex factors that sum below 1 differently
        ws.style.setProperty(p1, `${f * 100}fr`)
        ws.style.setProperty(p2, `${(1 - f) * 100}fr`)
        // a window can't shrink below its content; stop there rather than grow the workspace
        if (ws.getBoundingClientRect().height > r.height + 1) {
          ws.style.setProperty(p1, prev[0])
          ws.style.setProperty(p2, prev[1])
        }
        return
      }
      if (drag) {
        drag.dx = e.clientX - drag.x0
        drag.dy = e.clientY - drag.y0
        if (!drag.live) {
          if (Math.hypot(drag.dx, drag.dy) < 4) return
          drag.live = true
          touched()
          const r = drag.win.getBoundingClientRect()
          drag.win.style.transformOrigin = `${drag.x0 - r.left}px ${drag.y0 - r.top}px`
          drag.win.setAttribute('data-dragging', '')
          ws.setAttribute('data-dragging', '')
        }
        drag.win.style.transform = `translate(${drag.dx}px, ${drag.dy}px) scale(${LIFT})`
        const over = tiles().find((t) => t !== drag.win && inside(t.getBoundingClientRect(), e.clientX, e.clientY))
        setDrop(over ?? null)
        return
      }
      if (!desktop.matches || e.buttons) return
      const gap = gapAt(e.clientX, e.clientY)
      if (gap) ws.setAttribute('data-gap', gap)
      else ws.removeAttribute('data-gap')
    }

    const onUp = (e) => {
      if (resize) {
        resize = null
        ws.removeAttribute('data-resizing')
        if (ws.hasPointerCapture(e.pointerId)) ws.releasePointerCapture(e.pointerId)
        return
      }
      if (!drag) return
      const { win, live, target, dx, dy } = drag
      setDrop(null)
      drag = null
      ws.removeAttribute('data-dragging')
      if (ws.hasPointerCapture(e.pointerId)) ws.releasePointerCapture(e.pointerId)
      if (!live) return

      if (target && e.type === 'pointerup') {
        if (!reduced()) before.current = new Map(tiles().map((t) => [t.dataset.tile, t.getBoundingClientRect()]))
        win.style.transform = ''
        win.style.transformOrigin = ''
        win.removeAttribute('data-dragging')
        const a = win.dataset.tile
        const b = target.dataset.tile
        setOrder((o) => o.map((id) => (id === a ? b : id === b ? a : id)))
        return
      }

      // dropped on nothing: back into its tile
      const origin = win.style.transformOrigin
      const settle = () => {
        win.style.transformOrigin = ''
        win.removeAttribute('data-dragging')
      }
      win.style.transform = ''
      if (reduced()) return settle()
      win
        .animate(
          [
            { transformOrigin: origin, transform: `translate(${dx}px, ${dy}px) scale(${LIFT})` },
            { transformOrigin: origin, transform: 'none' },
          ],
          { duration: 480, easing: POP },
        )
        .finished.then(settle, settle)
    }

    // double-click a gap to reset the split
    const onDouble = (e) => {
      const gap = gapAt(e.clientX, e.clientY)
      if (!desktop.matches || !gap) return
      const props = gap === 'col' ? ['--mfact', '--sfact'] : ['--top', '--bottom']
      for (const p of props) ws.style.removeProperty(p)
    }

    const onLeave = () => ws.removeAttribute('data-gap')

    ws.addEventListener('pointerdown', onDown)
    ws.addEventListener('pointermove', onMove)
    ws.addEventListener('pointerup', onUp)
    ws.addEventListener('pointercancel', onUp)
    ws.addEventListener('pointerleave', onLeave)
    ws.addEventListener('dblclick', onDouble)
    return () => {
      ws.removeEventListener('pointerdown', onDown)
      ws.removeEventListener('pointermove', onMove)
      ws.removeEventListener('pointerup', onUp)
      ws.removeEventListener('pointercancel', onUp)
      ws.removeEventListener('pointerleave', onLeave)
      ws.removeEventListener('dblclick', onDouble)
    }
  }, [])

  const areaOf = (id) => AREAS[order.indexOf(id)]
  return { ref, areaOf }
}
