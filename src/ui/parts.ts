/**
 * The tools beside a part (settings button, stems,
 * plus) and moving a part by dragging its stems, with a drop line.
 * One set follows the part with the caret, one
 * the part under the pointer, so 2,000 parts do not carry 6,000 buttons.
 *
 * The stems are drawn here too, one pair beside the part with the caret or
 * along the selected parts, so no part paints outside its box (which would
 * stop the canvas skipping it off screen) and selecting 2,000 parts animates
 * one element, not 4,000. The handle is the target over them.
 */
import { type ComponentPublicInstance, type PropType, type VNode, computed, defineComponent, h, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ToolbarButton, ToolbarRoot } from 'reka-ui'
import { Draft, canHold, isEmptyBlock, isOpenContainer, moveBlocksTo, partAround } from '../editor/structure'
import { blocks as blockSelection, selectedBlocks } from '../editor/selection'
import { childrenOf, isSelfOrAncestor, parentOf } from '../model/tree'
import { partOf, track, useUi } from './context'
import { icon } from './icons'

export interface Box { top: number; height: number; start: number; end: number; visible: boolean }

/** How far a moved part, or the parts around it, still are from their new place while they glide there (motion.ts, playParts). */
function gliding(el: HTMLElement): { x: number; y: number } {
  const out = { x: 0, y: 0 }
  for (let at = el.closest<HTMLElement>('[data-block]'); at; at = at.parentElement?.closest<HTMLElement>('[data-block]') ?? null) {
    if (at.getAnimations().length === 0) continue
    const t = getComputedStyle(at).transform
    if (t === 'none') continue
    const m = new DOMMatrixReadOnly(t)
    out.x += m.m41; out.y += m.m42
  }
  return out
}

/** Where a part sits inside the work area, in logical terms (start is the reading start); a moved part, at its new place. */
export function measure(el: HTMLElement, work: HTMLElement): Box {
  const r = el.getBoundingClientRect(), w = work.getBoundingClientRect(), g = gliding(el)
  const rtl = getComputedStyle(work).direction === 'rtl'
  const left = r.left - g.x, right = r.right - g.x
  return {
    top: r.top - w.top + work.scrollTop - g.y,
    height: r.height,
    start: rtl ? w.right - right : left - w.left,
    end: rtl ? w.right - left : right - w.left,
    visible: true,
  }
}

/** Where a dragged part lands, and how that shows: a line in the gap, or a container it fills. */
interface Drop {
  parent: string | null
  before: string | null
  /** In the work area; a top-level gap spans the text column (start null). */
  line: { top: number; start: number | null; size: number } | null
  /** A container holding only an empty text, which the part takes the place of. */
  area: Box | null
}

/** The drop line in a gap, or the frame of a container the part will fill. */
function dropMark(drop: Drop | null): VNode | null {
  if (drop?.area) {
    const a = drop.area
    return h('div', { class: 'droparea', 'aria-hidden': 'true', style: { insetBlockStart: `${String(a.top)}px`, blockSize: `${String(a.height)}px`, insetInlineStart: `${String(a.start)}px`, inlineSize: `${String(a.end - a.start)}px` } })
  }
  const l = drop?.line
  if (!l) return null
  // A gap in a container spans that container; a top-level gap, the text column (the stylesheet).
  const across = l.start === null ? {} : { insetInlineStart: `${String(l.start)}px`, inlineSize: `${String(l.size)}px`, insetInlineEnd: 'auto' }
  return h('div', { class: 'dropline', 'aria-hidden': 'true', style: { insetBlockStart: `${String(l.top)}px`, ...across } })
}

export const PartTools = defineComponent({
  name: 'ProzaPartTools',
  props: {
    id: { type: String, required: true },
    /** The set under the pointer: a pointer convenience, hidden from assistive technology and the Tab order. */
    hover: { type: Boolean, default: false },
  },
  setup(props) {
    const ui = useUi()
    const { editor, t } = ui
    const box = reactive<Box>({ top: 0, height: 0, start: 0, end: 0, visible: false })
    /** Where the stems run: the part, or the first to the last selected part. */
    const stems = reactive({ top: 0, height: 0 })
    const last = ref(false)
    let ro: ResizeObserver | null = null

    /** Selected sibling parts other than this one, in any container: the stems run along all of them. */
    const range = computed((): [string, string] | null => {
      if (props.hover) return null
      const s = editor.selectionRef.value
      if (s.kind !== 'blocks') return null
      const ids = selectedBlocks(editor.tree, s)
      const first = ids[0], end = ids.at(-1)
      return first !== undefined && end !== undefined && ids.length > 1 && partOf(editor, first) === first ? [first, end] : null
    })
    /** Inside a container: the tools are the handle alone (decision 0021). */
    // The part may be gone (new content) before the interface drops its tools.
    const nested = computed(() => { track(editor.revision.value); return editor.tree.nodes.has(props.id) && parentOf(editor.tree, props.id) !== null })

    /**
     * Parts before this one in each container around it. When one of them grows this part moves
     * without resizing, and neither may the work area (a column shorter than its neighbour).
     */
    const above = (): (HTMLElement | null)[] => {
      const out: (HTMLElement | null)[] = []
      if (!editor.tree.nodes.has(props.id)) return out
      for (let cur = props.id, p = parentOf(editor.tree, cur); p !== null; cur = p, p = parentOf(editor.tree, p)) {
        for (const k of editor.kidsRef(p).value) { if (k === cur) break; out.push(editor.blockElement(k)) }
      }
      return out
    }

    const update = (): void => {
      const el = editor.blockElement(props.id), work = ui.work.value
      if (!el || !work) { box.visible = false; return }
      Object.assign(box, measure(el, work))
      const r = range.value
      const a = r ? editor.blockElement(r[0]) : null, b = r ? editor.blockElement(r[1]) : null
      if (a && b) {
        const top = measure(a, work).top, end = measure(b, work)
        Object.assign(stems, { top, height: end.top + end.height - top })
      } else Object.assign(stems, { top: box.top, height: box.height })
      last.value = childrenOf(editor.tree, null).at(-1) === props.id
    }
    // Geometry comes from ResizeObserver, which reports after the frame's own layout: the tools never
    // force a layout while the editor handles a key. Its first report measures a new part.
    // Observing anew also reports every target once: a part moved inside its container is measured then.
    const observe = ([el, ...more]: (HTMLElement | null)[]): void => {
      ro?.disconnect()
      const work = ui.work.value
      if (!el || !work || typeof ResizeObserver !== 'function') { box.visible = false; return }
      ro = new ResizeObserver(update)
      for (const target of [el, ...more, work]) if (target) ro.observe(target)
    }
    watch(() => {
      const r = range.value
      return [editor.blockElement(props.id), r ? editor.blockElement(r[0]) : null, r ? editor.blockElement(r[1]) : null, ...above()]
    }, observe, { immediate: true, flush: 'post' })
    // A part moved without changing any size (Move up): measure in the next frame.
    let frame = 0
    watch(editor.kidsRef(null), () => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; update() })
    })
    // The device preview eases the work area's padding in and out: every part moves and none resizes,
    // so the tools follow frame by frame until the work area's own transitions end.
    let following = 0
    const follow = (): void => {
      update()
      following = ui.work.value?.getAnimations().length ? requestAnimationFrame(follow) : 0
    }
    const onTransition = (e: TransitionEvent): void => { if (e.target === e.currentTarget && following === 0) follow() }
    watch(ui.work, (work, old) => {
      old?.removeEventListener('transitionrun', onTransition)
      work?.addEventListener('transitionrun', onTransition)
    }, { immediate: true })
    onBeforeUnmount(() => {
      ro?.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(following)
      ui.work.value?.removeEventListener('transitionrun', onTransition)
    })

    // --- Dragging by the stems -------------------------------------------
    const drop = ref<Drop | null>(null)
    let dragged = false

    /** The gap nearest to y among the other parts of `parent`: the part to go before, or null for the end. */
    const gapIn = (d: Draft, parent: string | null, y: number, work: HTMLElement): Drop | null => {
      const ids = d.kids(parent).filter((id) => id !== props.id)
      const box = parent === null ? null : editor.blockElement(parent)
      const frame = box ? measure(box, work) : null
      if (parent !== null) {
        if (!frame || ids.length === 0) return null
        if (ids.length === 1 && d.parent(props.id) !== parent && isEmptyBlock(d, ids[0]!)) return { parent, before: null, line: null, area: frame }
      }
      // Binary search: parts run top to bottom in any container.
      let lo = 0, hi = ids.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        const r = editor.blockElement(ids[mid]!)?.getBoundingClientRect()
        if (r && r.top + r.height / 2 < y) lo = mid + 1
        else hi = mid
      }
      const before = ids[lo] ?? null
      const at = editor.blockElement(before ?? ids.at(-1) ?? '')
      if (!at) return null
      const r = at.getBoundingClientRect(), w = work.getBoundingClientRect()
      const top = (before !== null ? r.top - 4 : r.bottom + 2) - w.top + work.scrollTop
      return { parent, before, line: { top, start: frame?.start ?? null, size: frame ? frame.end - frame.start : 0 }, area: null }
    }

    /**
     * The drop under the pointer: the innermost open container there that takes the part (never the
     * part itself or anything in it), then the nearest gap among its parts. Within EDGE of the outer
     * edge of the part holding that container (the Columns, the group) the gap outside it wins, so
     * getting out is as easy as getting in; the room between columns is the Columns' own, so outside too.
     */
    const EDGE = 10
    const dropAt = (d: Draft, x: number, y: number): Drop | null => {
      const work = ui.work.value
      if (!work) return null
      const tree = d.tree, type = d.node(props.id).type
      const hit = (work.getRootNode() as Document | ShadowRoot).elementsFromPoint(x, y)
        .find((e) => work.contains(e) && e.closest('[data-block]'))?.closest<HTMLElement>('[data-block]')?.dataset.block
      let at = hit !== undefined && tree.nodes.has(hit) ? hit : null
      while (at !== null) {
        if (!isSelfOrAncestor(tree, props.id, at) && isOpenContainer(d.ctx, at) && canHold(d, at, type)) {
          const part = editor.blockElement(partAround(d.ctx, at) ?? at)?.getBoundingClientRect()
          if (part && y - part.top >= EDGE && part.bottom - y >= EDGE) return gapIn(d, at, y, work)
          at = partAround(d.ctx, at) ?? at
        }
        at = parentOf(tree, at)
      }
      return canHold(d, null, type) ? gapIn(d, null, y, work) : null
    }

    const onPointerDown = (e: PointerEvent): void => {
      if (e.button !== 0) return
      const handle = e.currentTarget as HTMLElement
      const el = editor.blockElement(props.id)
      if (!el) return
      const y0 = e.clientY, x0 = e.clientX
      // The tree holds still while the part is dragged.
      const d = new Draft(editor.context())
      let on = false
      dragged = false
      const r0 = el.getBoundingClientRect(), w0 = ui.work.value?.getBoundingClientRect() ?? r0
      const room = { left: Math.min(0, w0.left - r0.left), right: Math.max(0, w0.right - r0.right) }
      handle.setPointerCapture(e.pointerId)
      const move = (ev: PointerEvent): void => {
        if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return
        if (!on) {
          on = true
          ui.dragging.value = props.id
          // Not a class: Vue owns the part's class and would drop it on its next patch.
          el.setAttribute('data-drag', '')
        }
        // The part follows the pointer both ways, lifted, so it reads as carried into a column; it stays
        // inside the work area, so a part as wide as the text moves only up and down.
        const dx = Math.min(Math.max(ev.clientX - x0, room.left), room.right)
        el.style.setProperty('translate', `${String(dx)}px ${String(ev.clientY - y0)}px`)
        drop.value = dropAt(d, ev.clientX, ev.clientY)
      }
      const doc = handle.ownerDocument
      const stop = (): void => {
        handle.removeEventListener('pointermove', move)
        handle.removeEventListener('pointerup', end)
        handle.removeEventListener('pointercancel', end)
        doc.removeEventListener('keydown', onKey, true)
        if (!on) return
        dragged = true
        el.removeAttribute('data-drag')
        el.style.removeProperty('translate')
        ui.dragging.value = null
        drop.value = null
      }
      const end = (ev: PointerEvent): void => {
        const target = drop.value
        if (handle.hasPointerCapture(ev.pointerId)) handle.releasePointerCapture(ev.pointerId)
        const was = on
        stop()
        if (!was || !target || ev.type !== 'pointerup') return
        // The selection stays on the moved part: the caret in it, or the part itself.
        const s = editor.selection
        const at = s.kind === 'text' ? s.blockId : s.kind === 'blocks' ? s.anchorId : null
        const keep = at !== null && editor.tree.nodes.has(at) && isSelfOrAncestor(editor.tree, props.id, at)
        editor.apply(moveBlocksTo(editor.context(), [props.id], target.parent, target.before, keep ? s : blockSelection(props.id)))
      }
      // Escape puts the part back; the release that follows is not a click.
      const onKey = (ev: KeyboardEvent): void => {
        if (ev.key !== 'Escape' || !on) return
        ev.preventDefault()
        ev.stopPropagation()
        stop()
      }
      handle.addEventListener('pointermove', move)
      handle.addEventListener('pointerup', end)
      handle.addEventListener('pointercancel', end)
      doc.addEventListener('keydown', onKey, true)
    }

    const toggleOptions = (): void => {
      // A drag ends in a click on the handle: that is not a request for the options.
      if (dragged) { dragged = false; return }
      ui.add.value = null
      ui.options.value = ui.options.value === props.id ? null : props.id
    }
    const toggleAdd = (): void => {
      ui.options.value = null
      const open = ui.add.value?.kind === 'part' && ui.add.value.id === props.id
      ui.add.value = open ? null : { kind: 'part', id: props.id }
    }
    const setSettingsButton = (instance: Element | ComponentPublicInstance | null): void => {
      const el: unknown = (instance as ComponentPublicInstance | null)?.$el
      ui.settingsButton.value = el instanceof HTMLElement ? el : null
    }

    return () => {
      if (!box.visible) return null
      const optionsOpen = ui.options.value === props.id
      const addOpen = ui.add.value?.kind === 'part' && ui.add.value.id === props.id
      const hidden = props.hover
      const inside = nested.value
      const btn = (attrs: Record<string, unknown>, content: VNode | null = null): VNode => (hidden
        ? h('button', { ...attrs, tabindex: -1 }, content ? [content] : [])
        : h(ToolbarButton, attrs, () => (content ? [content] : [])))
      const children = [
        inside ? null : btn({
          type: 'button', class: ['cfg', optionsOpen && 'is-on'], 'data-pz-cfg': props.id,
          ref: hidden ? undefined : setSettingsButton,
          'aria-label': t.partSettings, title: t.partSettingsTitle, 'aria-haspopup': 'dialog', 'aria-expanded': optionsOpen ? 'true' : 'false',
          onClick: toggleOptions,
        }, icon('sliders')),
        btn({
          type: 'button', class: 'legs', 'data-pz-legs': props.id,
          ref: hidden || !inside ? undefined : setSettingsButton,
          'aria-label': t.partHandle, title: t.partHandleTitle, 'aria-haspopup': 'dialog', 'aria-expanded': optionsOpen ? 'true' : 'false',
          onPointerdown: onPointerDown, onClick: toggleOptions,
        }),
        last.value ? null : btn({
          type: 'button', class: 'plus', 'data-pz-plus': props.id,
          'aria-label': t.addBelow, title: t.addBelowTitle, 'aria-haspopup': 'dialog', 'aria-expanded': addOpen ? 'true' : 'false',
          style: { insetBlockStart: `${String(box.height - 15)}px`, insetInlineStart: `calc(${String(box.end - box.start - 18)}px + var(--gut))` },
          onClick: toggleAdd,
        }),
      ]
      const style = { insetBlockStart: `${String(box.top)}px`, blockSize: `${String(box.height)}px`, insetInlineStart: `calc(${String(box.start)}px - var(--gut))` }
      const cls = ['gut', hidden && 'is-hover', inside && 'is-nested']
      const tools = hidden
        ? h('div', { class: cls, style, 'aria-hidden': 'true' }, children)
        : h(ToolbarRoot, { class: cls, style, 'aria-label': t.partTools, dir: t.dir, loop: true }, () => children)
      const r = range.value
      return [
        // Keyed by what they mark, so they draw down again for a new part or selection.
        props.hover ? null : h('div', {
          key: r ? r.join() : props.id,
          class: 'stems', 'aria-hidden': 'true',
          style: { insetBlockStart: `${String(stems.top)}px`, blockSize: `${String(stems.height)}px`, insetInlineStart: `${String(box.start - 16)}px` },
        }, [h('span'), h('span')]),
        tools,
        dropMark(drop.value),
      ]
    }
  },
})

/** The Add button under the last part (design: "Appender"). */
export const Appender = defineComponent({
  name: 'ProzaAppender',
  props: { label: { type: String as PropType<string>, required: true } },
  setup(props) {
    const ui = useUi()
    return () => {
      const open = ui.add.value?.kind === 'end'
      return h('div', { class: 'appender' }, h('button', {
        type: 'button', class: ['btn', 'btn-end', open && 'is-on'], 'data-pz-appender': '',
        'aria-haspopup': 'dialog', 'aria-expanded': open ? 'true' : 'false',
        onClick: () => { ui.options.value = null; ui.add.value = open ? null : { kind: 'end' } },
      }, [h('span', { class: 'plus-chip', 'aria-hidden': 'true' }), props.label]))
    }
  },
})
