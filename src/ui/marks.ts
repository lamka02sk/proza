/**
 * The checker's problems marked while writing (`a11y.inline`, decision 0024).
 * Its own chunk: loaded only by a host that turns the marks on.
 */
import { computed, defineComponent, h, onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'
import type { Finding } from '../editor/editor'
import { MARK, hasWords, highlighter } from './checker'
import { partOf, useUi } from './context'
import { icon } from './icons'
import { type Box, measure } from './parts'

/**
 * The problems marked while writing (`a11y.inline`, decision 0024): the words of each highlighted,
 * a badge on the top edge of each part with problems, at its end (their number; filled when one is an error,
 * a ring otherwise, so never colour alone; it pulses so it is not missed) and an outline around a part whose problem has no words.
 * A pointer convenience, out of the Tab order and the accessibility tree: the badge opens the check
 * panel at the part's first problem, which the keyboard reaches with Alt+Shift+A.
 */
const ProblemMarks = defineComponent({
  name: 'ProzaProblemMarks',
  props: { findings: { type: Object as () => Ref<readonly Finding[]>, required: true } },
  setup(props) {
    const ui = useUi()
    const { editor, t } = ui
    const paint = highlighter(editor, MARK)
    // After the render: the first time, the fields are mounted only then.
    watch(props.findings, (list) => { paint(list) }, { immediate: true, flush: 'post' })
    onBeforeUnmount(() => { paint([]) })

    /** Per part, in reading order: its problems, and the blocks in it whose problem has no words. */
    const parts = computed(() => {
      const by = new Map<string, { list: Finding[]; whole: Map<string, boolean> }>()
      for (const f of props.findings.value) {
        if (!editor.tree.nodes.has(f.blockId)) continue
        const id = partOf(editor, f.blockId) ?? f.blockId
        let e = by.get(id)
        if (!e) by.set(id, (e = { list: [], whole: new Map() }))
        e.list.push(f)
        if (!hasWords(f)) e.whole.set(f.blockId, e.whole.get(f.blockId) === true || f.severity === 'error')
      }
      return by
    })

    // Geometry after layout, never while a key is handled: a frame after the findings, the text or a size changes.
    const boxes = shallowRef(new Map<string, Box>())
    let frame = 0
    const update = (): void => {
      frame = 0
      const work = ui.work.value
      if (!work) return
      const out = new Map<string, Box>()
      for (const [id, e] of parts.value) for (const b of [id, ...e.whole.keys()]) {
        const el = editor.blockElement(b)
        if (el && !out.has(b)) out.set(b, measure(el, work))
      }
      boxes.value = out
    }
    const later = (): void => { if (!frame) frame = requestAnimationFrame(update) }
    watch([parts, editor.revision], later, { immediate: true })
    let ro: ResizeObserver | null = null
    watch(ui.work, (work) => {
      ro?.disconnect()
      if (!work || typeof ResizeObserver !== 'function') return
      ro = new ResizeObserver(later)
      ro.observe(work)
      const canvas = work.querySelector('.pz-canvas')
      if (canvas) ro.observe(canvas)
      work.addEventListener('transitionrun', later)
    }, { immediate: true, flush: 'post' })
    onBeforeUnmount(() => { ro?.disconnect(); cancelAnimationFrame(frame); ui.work.value?.removeEventListener('transitionrun', later) })

    const open = (id: string): void => { ui.checkAt.value = id; ui.checkOpen.value = true }
    const px = (n: number): string => `${String(n)}px`

    return () => {
      const all = boxes.value
      return h('div', { class: 'ck-marks', 'aria-hidden': 'true' }, [...parts.value].flatMap(([id, e]) => {
        const box = all.get(id)
        if (!box) return []
        const error = e.list.some((f) => f.severity === 'error')
        const n = e.list.length
        return [
          ...[...e.whole].map(([b, err]) => {
            const r = all.get(b)
            return r ? h('div', {
              key: `area:${b}`, class: ['ck-area', err ? 'is-error' : 'is-warning'],
              // Just outside the part, so the outline never covers its edge.
              style: { insetBlockStart: px(r.top - 4), blockSize: px(r.height + 8), insetInlineStart: px(r.start - 4), inlineSize: px(r.end - r.start + 8) },
            }) : null
          }),
          h('button', {
            key: `badge:${id}`, type: 'button', tabindex: -1, 'data-pz-marks': id,
            class: ['ck-badge', error ? 'is-error' : 'is-warning'],
            title: [t.checkCount(n), ...e.list.map((f) => editor.describe(f).message)].join('\n'),
            // On the part's top edge, towards its end: out of the text, and out of the column where the part above has its plus.
            style: { insetBlockStart: px(box.top - 12), insetInlineStart: px(box.end - 30) },
            // The focus stays in the text until the panel takes it.
            onMousedown: (ev: MouseEvent) => { ev.preventDefault() },
            onClick: () => { open(id) },
          }, [icon('access'), h('span', null, n > 99 ? '99+' : String(n))]),
        ]
      }))
    }
  },
})

export default ProblemMarks
