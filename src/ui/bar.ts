/**
 * Bars over the canvas: a container's bar (Columns, Group), the small
 * inverted bar over its start corner while the selection is inside it
 * (decision 0021), and how such bars step aside so the parts under them stay
 * clickable (the table's cell bar too).
 */
import { type Ref, type VNode, defineComponent, h, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ToolbarButton, ToolbarRoot, ToolbarSeparator } from 'reka-ui'
import { blocks as blockSelection } from '../editor/selection'
import { parentOf } from '../model/tree'
import { type Ui, useUi } from './context'
import { type Box, measure } from './parts'

/**
 * A bar over other parts steps aside while the pointer is over one of them (`over` finds it, `own` says it
 * is the bar's own), and when the pointer comes onto the bar from one of them, so that part stays clickable;
 * from its own part, or from outside the parts, the pointer reaches the bar. `anchor` is the element the bar
 * belongs to, `below` says the bar is under it rather than above.
 */
export function useStepAside(ui: Ui, over: string, own: (el: HTMLElement) => boolean, anchor: () => HTMLElement | null, below: () => boolean = () => false): { away: Ref<boolean>; setBar: (el: unknown) => void; bar: () => HTMLElement | null } {
  const away = ref(false)
  let bar: HTMLElement | null = null
  let armed = true
  const onMove = (e: PointerEvent): void => {
    const a = anchor()
    if (!a || !bar) { away.value = false; return }
    const at = e.target instanceof Element ? e.target.closest<HTMLElement>(over) : null
    const r = bar.getBoundingClientRect(), box = a.getBoundingClientRect()
    // The bar and the gap to its part.
    const edge = below() ? box.bottom - 2 : box.top + 2
    const corridor = e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= Math.min(r.top - 8, edge) && e.clientY <= Math.max(r.bottom + 8, edge)
    const mine = at !== null && own(at)
    if (mine || (at === null && !corridor)) armed = true
    else if (at !== null && !corridor) armed = false
    away.value = corridor ? !armed : at !== null && !mine
  }
  watch(() => ui.work.value, (work, before) => {
    before?.removeEventListener('pointermove', onMove)
    work?.addEventListener('pointermove', onMove)
  }, { immediate: true })
  onBeforeUnmount(() => { ui.work.value?.removeEventListener('pointermove', onMove) })
  const setBar = (el: unknown): void => {
    const node: unknown = el && typeof el === 'object' && '$el' in el ? el.$el : el
    bar = node instanceof HTMLElement ? node : null
  }
  return { away, setBar, bar: () => bar }
}

/** One button of a bar: an icon with its name as the accessible name and the title. */
export const barButton = (label: string, content: VNode, attrs: Record<string, unknown>): VNode =>
  h(ToolbarButton, { class: 'btn btn-icon', 'aria-label': label, title: label, ...attrs }, () => content)

/**
 * A container's bar: its name, a button that selects the container whole (so Delete, the stems and the
 * options then act on it), then the container's own commands (the slot). It sits above the container,
 * over the end of the part before it, and under the container when there is no room above (the first
 * part of the text). It never covers the container's own text, and it moves only with the container.
 */
export const ContainerBar = defineComponent({
  name: 'ProzaContainerBar',
  props: { id: { type: String, required: true } },
  setup(p, { slots }) {
    const ui = useUi()
    const { editor, t } = ui
    const box = reactive<Box & { width: number; below: boolean }>({ top: 0, height: 0, start: 0, end: 0, visible: false, width: 0, below: false })
    const element = (): HTMLElement | null => editor.blockElement(p.id)
    const { away, setBar, bar } = useStepAside(ui, '[data-block], .appender', (el) => element()?.contains(el) === true, element, () => box.below)

    let ro: ResizeObserver | null = null
    // Geometry from ResizeObserver, after the frame's layout: never read while a key is handled.
    const update = (): void => {
      const el = element(), work = ui.work.value
      if (!el || !work) { box.visible = false; return }
      const m = measure(el, work)
      Object.assign(box, m, { width: work.clientWidth, below: m.top < (bar()?.offsetHeight ?? 46) + 8 })
    }
    /** Parts before the container in each container around it: when one grows, the container moves without resizing. */
    const above = (): (HTMLElement | null)[] => {
      const out: (HTMLElement | null)[] = []
      if (!editor.tree.nodes.has(p.id)) return out
      for (let cur = p.id, up = parentOf(editor.tree, cur); up !== null; cur = up, up = parentOf(editor.tree, up)) {
        for (const k of editor.kidsRef(up).value) { if (k === cur) break; out.push(editor.blockElement(k)) }
      }
      return out
    }
    watch(() => [element(), ...above()], ([el, ...more]) => {
      ro?.disconnect()
      const work = ui.work.value
      if (!el || !work || typeof ResizeObserver !== 'function') { box.visible = false; return }
      ro = new ResizeObserver(update)
      for (const target of [el, ...more, work, bar()]) if (target) ro.observe(target)
    }, { immediate: true, flush: 'post' })
    // The bar's own height decides whether it fits above (it wraps in a narrow field).
    const setRef = (el: unknown): void => { setBar(el); const b = bar(); if (b) ro?.observe(b) }
    onBeforeUnmount(() => { ro?.disconnect() })

    return () => {
      const s = editor.selectionRef.value
      // Words selected: the format bar is above them, so the bar steps aside (as the cell bar does). Dragging: out of the way.
      if (!box.visible || (s.kind === 'text' && s.anchor !== s.focus) || ui.dragging.value !== null) return null
      const node = editor.nodeRef(p.id).value
      if (!node) return null
      const name = editor.editingFor(node.type)?.title(node, editor.strings) ?? node.type
      const style = {
        insetBlockStart: `${String(box.below ? box.top + box.height : box.top)}px`,
        insetInlineStart: `${String(box.start)}px`,
        maxInlineSize: `${String(Math.max(120, box.width - box.start - 8))}px`,
      }
      return h(ToolbarRoot, {
        ref: setRef, class: ['part-tools', 'cellbar', 'ctbar', box.below && 'is-below', away.value && 'is-away'], style,
        'aria-label': t.layout.tools(name), dir: t.dir, loop: true, 'data-pz-bar': p.id,
      }, () => [
        h(ToolbarButton, {
          class: 'btn ctbar-name', title: t.layout.selectWhole, 'data-pz-select-whole': '',
          onClick: () => { editor.select(blockSelection(p.id)) },
        }, () => name),
        h(ToolbarSeparator, { class: 'ctbar-sep' }),
        slots.default?.(),
      ])
    }
  },
})
