/**
 * The format bar: bold, italic, link, colour and
 * more, for the field with the caret. Three placements, one component:
 *
 * - `bubble` (default): above the selected words, or with nothing selected above the part with the caret,
 *   whose whole text it then acts on; typing hides it until the pointer or the caret moves.
 * - `docked`: sticky at the top of the field, whenever a field has the caret.
 * - `touch`: above the on-screen keyboard (visualViewport), in the top layer.
 */
import { type PropType, type VNode, computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIndicator, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuRoot, DropdownMenuTrigger, ToolbarButton, ToolbarRoot,
} from 'reka-ui'
import type { FormatTarget } from '../editor/editor'
import { type Mark, type RichTextValue, checkFormatAttrs, isFormatActive } from '../model/richtext'
import { safeUrl } from '../model/url'
import { type LinkSuggestion, useUi, track } from './context'
import { icon } from './icons'
import { useStepAside } from './bar'
import { SWATCH_LIST_MAX, gridStep } from './controls'
import { selectedPicture } from './picture'
import { keyboardInset } from './search'

const MORE = ['underline', 'strikethrough', 'code', 'kbd', 'superscript', 'subscript'] as const
/** Formats whose attribute is written in a field of the bar, and that attribute. */
const FIELDS = { abbr: 'title', lang: 'lang' } as const
type FieldFormat = keyof typeof FIELDS
/** The languages the Language field suggests, by their names in the interface language; any other code can be typed. */
const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'cs', 'sk', 'hu', 'uk', 'ru', 'ro', 'hr', 'sl', 'sr', 'bg', 'el', 'tr',
  'sv', 'da', 'nb', 'fi', 'et', 'lv', 'lt', 'ga', 'ca', 'eu', 'la', 'ar', 'he', 'zh', 'ja', 'ko', 'hi']
const RTL_SCRIPTS = new Set(['Arab', 'Hebr', 'Thaa', 'Syrc', 'Nkoo', 'Adlm', 'Rohg', 'Mand', 'Samr'])

function writtenRtl(tag: string): boolean {
  try { return RTL_SCRIPTS.has(new Intl.Locale(tag).maximize().script ?? '') } catch { return false }
}

function languageNames(lang: string): (code: string) => string {
  try {
    const names = new Intl.DisplayNames([lang], { type: 'language' })
    return (code) => names.of(code) ?? code
  } catch { return (code) => code }
}

export const FormatBar = defineComponent({
  name: 'ProzaFormatBar',
  props: { placement: { type: String as PropType<'bubble' | 'docked' | 'touch'>, required: true } },
  setup(props) {
    const ui = useUi()
    const { editor, t } = ui
    const el = ref<HTMLElement>()
    const url = ref('')
    const urlError = ref(false)
    const newWindow = ref(false)
    // Legacy HTML (decision 0025): a link may carry a name for screen readers.
    const linkLabel = ref('')
    // Link search (`links`): the host's pages and the parts of this text with an anchor.
    const found = ref<readonly LinkSuggestion[]>([])
    const searching = ref(false)
    const activeLink = ref(-1)
    let searchTimer: ReturnType<typeof setTimeout> | undefined
    let searchAbort: AbortController | null = null
    const anchors = (q: string): LinkSuggestion[] => {
      const out: LinkSuggestion[] = []
      const needle = q.toLowerCase()
      for (const n of editor.tree.nodes.values()) {
        const a = n.attrs.anchor
        if (typeof a !== 'string' || a === '') continue
        const title = editor.labelFor(n)
        if (needle === '' || a.toLowerCase().includes(needle) || title.toLowerCase().includes(needle)) out.push({ title, url: `#${a}`, kind: t.linkAnchor })
      }
      return out.slice(0, 5)
    }
    const search = (q: string): void => {
      clearTimeout(searchTimer)
      searchAbort?.abort()
      activeLink.value = -1
      // An address being typed is not a search.
      if (/^(?:[a-z][a-z0-9+.-]*:|\/|www\.)/i.test(q)) { found.value = []; searching.value = false; return }
      const local = anchors(q)
      found.value = local
      const host = ui.links
      if (!host || q.trim() === '') return
      searching.value = true
      searchTimer = setTimeout(() => {
        const abort = new AbortController()
        searchAbort = abort
        host(q.trim(), { signal: abort.signal }).then((list) => {
          if (abort.signal.aborted) return
          // Only addresses the allow-list accepts are offered.
          found.value = [...local, ...list.filter((s) => typeof s.url === 'string' && safeUrl(s.url) !== null).slice(0, 8)]
          searching.value = false
          editor.announce(found.value.length === 0 ? t.linkNoResults : t.linkResults(found.value.length))
        }, () => { if (!abort.signal.aborted) searching.value = false })
      }, 250)
    }
    onBeforeUnmount(() => { clearTimeout(searchTimer); searchAbort?.abort() })
    // Abbreviation and Language: a field in the bar, as for a link.
    const editing = ref<FieldFormat | null>(null)
    /** The colour under the pointer or focus in a long palette's grid. */
    const colorName = ref<string | null>(null)
    /**
     * WebKit leaves the selection in the text while a menu item has the focus, and a letter typed
     * for the menu's jump-to-name replaced the selected words. Keypress comes after the menu's keydown,
     * which skips a cancelled event.
     */
    const keepTextFromMenu = (e: KeyboardEvent): void => { e.preventDefault() }
    const draft = ref('')
    const draftError = ref(false)
    const activeLang = ref(-1)
    const names = computed(() => languageNames(editor.strings.lang))
    const languages = computed(() => {
      if (editing.value !== 'lang') return []
      const q = draft.value.trim().toLocaleLowerCase()
      const name = names.value
      return LANGUAGES.map((code) => ({ code, name: name(code) }))
        .filter((l) => q === '' || l.code.startsWith(q) || l.name.toLocaleLowerCase().includes(q))
        .slice(0, 6)
    })
    // Typing hides a bar shown at the caret, as in other block editors: it would cover the text being written.
    // It comes back when the pointer moves or the caret moves by keys.
    const typing = ref(false)
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
      typing.value = e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter'
    }
    const onMove = (): void => { typing.value = false }
    if (props.placement === 'bubble') {
      watch(ui.work, (work, old) => {
        old?.removeEventListener('keydown', onKey)
        old?.removeEventListener('pointermove', onMove)
        work?.addEventListener('keydown', onKey)
        work?.addEventListener('pointermove', onMove)
      }, { immediate: true })
      onBeforeUnmount(() => { ui.work.value?.removeEventListener('keydown', onKey); ui.work.value?.removeEventListener('pointermove', onMove) })
    }
    const pos = ref<{ x: number; y: number; below: boolean } | null>(null)
    // The bar at a bare caret covers the end of the part above: over another part it steps aside, as a
    // container's bar does, so that part stays clickable. Coming onto it from its own part reaches it.
    const caretOnly = computed(() => editor.selectionRef.value.kind === 'text' && !hasRange.value && !ui.linking.value && editing.value === null)
    const partEl = (): HTMLElement | null => (ui.part.value === null ? null : editor.blockElement(ui.part.value))
    const aside = useStepAside(ui, '[data-block]', (b) => { const p = partEl(); return p !== null && (p.contains(b) || b.contains(p)) }, partEl, () => pos.value?.below === true)
    const inset = ref(0)

    // The field with the caret, or text selected across parts.
    const field = computed((): FormatTarget | undefined => {
      track(editor.revision.value, editor.selectionRef.value)
      return editor.formatTarget()
    })
    const hasRange = computed(() => {
      const s = editor.selectionRef.value
      return s.kind === 'range' || (s.kind === 'text' && s.anchor !== s.focus)
    })
    const visible = computed(() => {
      const f = field.value
      if (!f || !ui.focused.value || !(f.allows('bold') || f.allows('link'))) return false
      if (props.placement === 'bubble') {
        if (ui.linking.value || editing.value !== null) return true
        // A picture selected on its own has its panel instead (picture.ts).
        if (ui.pictureNew.value !== null || selectedPicture(editor) !== null || ui.pointerDown.value) return false
        return hasRange.value || !typing.value
      }
      return true
    })
    /** With nothing selected the bar stands for the whole text of the part (empty text aside: there the caret's formats). */
    const wholeText = (): RichTextValue | null => {
      const s = editor.selection
      if (s.kind !== 'text' || s.anchor !== s.focus) return null
      const v = editor.field(s.blockId, s.field)?.value
      return v && v.text.length > 0 ? v : null
    }
    /** Formats edited where the caret is (a link, an abbreviation, a language) rather than over the whole text. */
    const AT_CARET = ['link', ...Object.keys(FIELDS)]
    /** The format the bar shows: over the whole text with nothing selected, the caret's own for a link and the like. */
    const markFor = (type: string): Mark | null => {
      const f = field.value
      const v = wholeText()
      if (!v || (AT_CARET.includes(type) && f?.formatAt(type))) return f?.formatAt(type) ?? null
      const r = v.formats.find((x) => x.type === type && x.start === 0 && x.end === v.text.length)
      return r ? { type: r.type, ...(r.attrs ? { attrs: r.attrs } : {}) } : null
    }
    // Pressed states, read from the field on each selection or document change. A string, so typing
    // that changes no format leaves it equal and re-renders nothing.
    const activeKey = computed(() => {
      track(editor.revision.value, editor.selectionRef.value)
      const f = visible.value ? field.value : undefined
      if (!f) return ''
      const v = wholeText()
      if (!v) return f.activeMarks().map((m) => m.type).sort().join(' ')
      const on = [...editor.formats.keys()].filter((type) => isFormatActive(v, 0, v.text.length, type))
      return [...new Set([...on, ...AT_CARET.filter((type) => f.formatAt(type))])].sort().join(' ')
    })
    const active = computed(() => new Set(activeKey.value.split(' ')))

    // --- Bubble position: above the first selected line, kept inside the field.
    const place = (): void => {
      if (props.placement !== 'bubble' || !visible.value) { pos.value = null; return }
      const f = field.value, work = ui.work.value
      if (!f || !work) return
      // Nothing selected: above the part, from the start of its text.
      const caretOnly = editor.selection.kind === 'text' && editor.selection.anchor === editor.selection.focus && !ui.linking.value && editing.value === null
      // With only a caret the bar belongs to the whole part, not to the field holding the caret:
      // a list item, a quote's citation, a caption or a table cell is one field among several.
      const part = caretOnly && ui.part.value !== null ? editor.blockElement(ui.part.value) : null
      const box = (part ?? f.element).getBoundingClientRect()
      const rects = caretOnly ? [] : f.selectionRects()
      const first = rects[0] ?? box
      const lastRect = rects.at(-1) ?? first
      const w = work.getBoundingClientRect()
      const half = (el.value?.offsetWidth ?? 200) / 2
      const middle = caretOnly ? (t.dir === 'rtl' ? box.right - half : box.left + half) : (first.left + (rects.length > 1 ? Math.max(...rects.map((r) => r.right)) : first.right)) / 2
      const x = Math.max(half + 4, Math.min(w.width - half - 4, middle - w.left))
      // Above the words unless that would leave the viewport; then below them. Never over them (WCAG 2.4.11).
      const height = (el.value?.offsetHeight ?? 38) + 8
      /** The bottom edge for the bar above `top`: above a container's or a table cell's own bar there, never over it. */
      const clear = (top: number): number => {
        let y = top
        const left = w.left + x - half, right = w.left + x + half
        for (const other of work.querySelectorAll<HTMLElement>('.part-tools:not(.is-away)')) {
          const r = other.getBoundingClientRect()
          if (r.width > 0 && r.right > left && r.left < right && r.bottom > y - height && r.top < y) y = r.top - 4
        }
        return y
      }
      if (caretOnly) {
        // Always at the top left of the part; when its top is out of view, at the top of the view, so it stays reachable.
        pos.value = { x, y: Math.max(clear(box.top), height + 8) - w.top + work.scrollTop, below: false }
        return
      }
      const below = first.top < 56
      pos.value = { x, y: (below ? lastRect.bottom : clear(first.top)) - w.top + work.scrollTop, below }
    }
    // Again two frames on: a container's bar beside it is placed from a size observer, a frame after the selection moves.
    let again = 0
    watch([visible, editor.selectionRef, editor.revision, ui.linking, editing, typing], () => {
      void nextTick(place)
      cancelAnimationFrame(again)
      again = requestAnimationFrame(() => { again = requestAnimationFrame(place) })
    })
    onBeforeUnmount(() => { cancelAnimationFrame(again) })

    // --- Touch: dock above the keyboard.
    let vvCleanup: (() => void) | null = null
    const dock = (): void => {
      const view = el.value?.ownerDocument.defaultView
      if (!view) return
      inset.value = keyboardInset(view.innerHeight, view.visualViewport)
    }
    onMounted(() => {
      if (props.placement !== 'touch') return
      const vv = el.value?.ownerDocument.defaultView?.visualViewport
      if (!vv) return
      vv.addEventListener('resize', dock)
      vv.addEventListener('scroll', dock)
      vvCleanup = () => { vv.removeEventListener('resize', dock); vv.removeEventListener('scroll', dock) }
      dock()
    })
    onBeforeUnmount(() => { vvCleanup?.() })
    // The touch bar lives in the top layer so no host stacking context covers it.
    watch(visible, (v) => {
      void nextTick(() => {
        const bar = el.value
        if (props.placement !== 'touch' || !bar || typeof bar.showPopover !== 'function') return
        try { if (v) bar.showPopover(); else bar.hidePopover() } catch { /* already in that state */ }
      })
    })

    // --- Actions
    /** Put the caret back where the editor has it, then act on the field. */
    /**
     * Act on the selected words, or with nothing selected on the whole text of the part, after which the caret is
     * back where it was. A `keep` format under the caret (a link being edited) changes as it is instead.
     */
    const withField = (fn: (f: FormatTarget) => void, keep?: string): void => {
      const f = field.value
      const s = editor.selection
      if (!f) return
      if (s.kind !== 'text') { if (s.kind === 'range') fn(f); return }
      const one = editor.field(s.blockId, s.field)
      if (!one) return
      one.setSelection({ anchor: s.anchor, focus: s.focus })
      const whole = s.anchor === s.focus && one.value.text.length > 0 && !(keep !== undefined && one.formatAt(keep))
      if (whole) one.setSelection({ anchor: 0, focus: one.value.text.length })
      fn(f)
      if (whole) { const at = Math.min(s.focus, one.value.text.length); editor.select({ kind: 'text', blockId: s.blockId, field: s.field, anchor: at, focus: at }) }
    }
    const toggle = (type: string): void => { withField((f) => { f.toggleFormat({ type }) }) }

    // Whether the words already have the link (or abbreviation, language) the open field edits: read when it opens,
    // as the text no longer reports its selection once the field has the focus.
    const present = ref(false)
    const openLink = (): void => {
      present.value = markFor('link') !== null
      const href = markFor('link')?.attrs?.href
      url.value = typeof href === 'string' ? href : ''
      urlError.value = false
      newWindow.value = markFor('link')?.attrs?.target === '_blank'
      linkLabel.value = markFor('link')?.attrs?.['aria-label'] ?? ''
      found.value = []
      activeLink.value = -1
      ui.linking.value = true
      void nextTick(() => { el.value?.querySelector<HTMLInputElement>('input.field')?.focus() })
    }
    // The link field opened from elsewhere (the picture panel's Link) starts from the link there, as Mod+K does.
    watch(ui.linking, (on, was) => { if (on && !was && props.placement !== 'touch') openLink() })
    const closeLink = (refocus: boolean): void => {
      ui.linking.value = false
      found.value = []
      searchAbort?.abort()
      if (refocus) ui.focusText()
    }
    const applyLink = (chosen?: LinkSuggestion): void => {
      const href = safeUrl(chosen?.url ?? url.value)
      if (!href || href === '') { urlError.value = true; return }
      withField((f) => {
        const sel = editor.selection
        const one = sel.kind === 'text' ? editor.field(sel.blockId, sel.field) : undefined
        const s = one?.selection
        if (one && s && s.anchor === s.focus && !f.formatAt('link')) {
          // Nothing selected and no link here: the page's title (or the address) becomes the linked words.
          const words = chosen?.title ?? href
          const at = s.focus
          one.insertText(words)
          one.setSelection({ anchor: at, focus: at + words.length })
        }
        f.setLink(href, { newWindow: newWindow.value, ...(editor.legacy ? { label: linkLabel.value } : {}) })
      }, 'link')
      closeLink(true)
    }
    const focusInput = (): void => { void nextTick(() => { el.value?.querySelector<HTMLInputElement>('input.field')?.focus() }) }
    const openField = (kind: FieldFormat): void => {
      present.value = markFor(kind) !== null
      const v = markFor(kind)?.attrs?.[FIELDS[kind]]
      draft.value = typeof v === 'string' ? v : ''
      draftError.value = false
      activeLang.value = -1
      editing.value = kind
      focusInput()
    }
    const closeField = (refocus: boolean): void => {
      editing.value = null
      if (refocus) ui.focusText()
    }
    // Leaving the editor closes the field, as it does the link field (root.ts).
    watch(ui.focused, (on) => { if (!on) editing.value = null })
    /** The language the field means: the one picked by arrows, or named in full, or the only one left; else what was typed. */
    const chosenLanguage = (): string => {
      const list = languages.value
      const q = draft.value.trim().toLocaleLowerCase()
      const hit = activeLang.value >= 0 ? list[activeLang.value] : list.find((l) => l.code === q || l.name.toLocaleLowerCase() === q) ?? (list.length === 1 ? list[0] : undefined)
      return hit?.code ?? draft.value.trim()
    }
    const applyField = (value: string): void => {
      const kind = editing.value
      if (!kind || value.trim() === '') return
      const attrs: Record<string, string> = { [FIELDS[kind]]: value.trim() }
      if (kind === 'lang') {
        // Words in a language written the other way round from the text around them say so.
        const dir = writtenRtl(value) ? 'rtl' : 'ltr'
        if (dir !== t.dir) attrs.dir = dir
      }
      if (checkFormatAttrs(kind, attrs, editor.formats) === null) { draftError.value = true; return }
      withField((f) => { f.setFormat({ type: kind, attrs }) }, kind)
      closeField(true)
    }

    // Mod+K in a field opens the link field here.
    const offLink = editor.on('requestLink', () => { openLink() })
    onBeforeUnmount(offLink)

    // Clicks keep the caret in the text: no button takes the focus from the field by pointer.
    const keep = (e: MouseEvent): void => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault() }

    return () => {
      const f = field.value
      const show = visible.value
      // A bubble that is not showing has nothing to render.
      if (!show && props.placement === 'bubble') return null
      const cls = ['bubble', `fmt-${props.placement}`, show && 'is-on', ui.linking.value && 'is-linking', pos.value?.below && 'is-below', props.placement === 'bubble' && caretOnly.value && aside.away.value && 'is-away']
      const style = props.placement === 'bubble' && pos.value
        ? { insetInlineStart: `${String(pos.value.x)}px`, insetBlockStart: `${String(pos.value.y)}px` }
        : props.placement === 'touch' ? { insetBlockEnd: `${String(inset.value)}px` } : {}
      const common = {
        // The toolbar is a component: its element is $el.
        ref: (r: unknown) => { el.value = r instanceof HTMLElement ? r : r !== null && typeof r === 'object' && '$el' in r && r.$el instanceof HTMLElement ? r.$el : undefined; aside.setBar(el.value) },
        class: cls,
        style,
        onMousedown: keep,
        ...(props.placement === 'touch' ? { popover: 'manual' } : {}),
        ...(show ? {} : { hidden: true }),
      }
      if (ui.linking.value && show) {
        const linked = present.value
        const list = found.value
        const optionId = (i: number): string => `pz-link-opt-${String(i)}`
        const open = list.length > 0 || searching.value
        return h('div', { ...common, role: 'group', 'aria-label': t.link }, [
          h('input', {
            class: 'field', type: 'text', inputmode: 'url', 'aria-label': t.linkAddress, placeholder: ui.links ? t.linkSearchPlaceholder : t.linkPlaceholder, value: url.value,
            role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'pz-link-list',
            'aria-activedescendant': activeLink.value >= 0 ? optionId(activeLink.value) : undefined,
            'aria-invalid': urlError.value ? 'true' : undefined, 'aria-describedby': urlError.value ? 'pz-link-error' : undefined,
            autocomplete: 'off', spellcheck: 'false',
            onInput: (e: Event) => { url.value = (e.target as HTMLInputElement).value; urlError.value = false; search(url.value) },
            onKeydown: (e: KeyboardEvent) => {
              if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && list.length > 0) {
                e.preventDefault()
                activeLink.value = (activeLink.value + (e.key === 'ArrowDown' ? 1 : -1) + list.length + 1) % (list.length + 1)
                if (activeLink.value === list.length) activeLink.value = -1
              }
              if (e.key === 'Enter') { e.preventDefault(); applyLink(activeLink.value >= 0 ? list[activeLink.value] : undefined) }
              if (e.key === 'Escape') {
                e.preventDefault(); e.stopPropagation()
                if (open) { found.value = []; activeLink.value = -1 } else closeLink(true)
              }
            },
          }),
          editor.legacy ? h('input', {
            class: 'field field-aux', type: 'text', 'aria-label': t.ariaLabel, placeholder: t.ariaLabel, value: linkLabel.value, autocomplete: 'off',
            onInput: (e: Event) => { linkLabel.value = (e.target as HTMLInputElement).value },
            onKeydown: (e: KeyboardEvent) => {
              if (e.key === 'Enter') { e.preventDefault(); applyLink() }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLink(true) }
            },
          }) : null,
          h('button', { type: 'button', class: ['btn', 'btn-icon', newWindow.value && 'is-on'], 'aria-pressed': newWindow.value ? 'true' : 'false', 'aria-label': t.newWindow, title: `${t.newWindow}. ${t.newWindowHint}`, onClick: () => { newWindow.value = !newWindow.value } }, icon('external')),
          h('button', { type: 'button', class: 'btn btn-add', onClick: () => { applyLink() } }, linked ? t.saveLink : t.addLink),
          linked ? h('button', { type: 'button', class: 'btn btn-icon', 'aria-label': t.removeLink, title: t.removeLink, onClick: () => { withField((ff) => { ff.setLink(null) }, 'link'); closeLink(true) } }, icon('trash')) : null,
          h('button', { type: 'button', class: 'btn btn-icon', 'aria-label': t.cancel, title: t.cancel, onClick: () => { closeLink(true) } }, icon('close')),
          urlError.value ? h('p', { class: 'bubble-error', id: 'pz-link-error', role: 'alert' }, t.linkInvalid) : null,
          open && !urlError.value ? h('div', { class: 'link-results' }, [
            h('ul', { id: 'pz-link-list', role: 'listbox', 'aria-label': t.linkSuggestions }, list.map((s, i) => h('li', {
              id: optionId(i), role: 'option', class: ['link-opt', i === activeLink.value && 'is-active'], 'aria-selected': i === activeLink.value ? 'true' : 'false',
              onMousedown: (e: MouseEvent) => { e.preventDefault() },
              onClick: () => { applyLink(s) },
            }, [h('span', { class: 'link-title' }, s.title), h('span', { class: 'link-url' }, s.kind ? `${s.kind} · ${s.url}` : s.url)]))),
            searching.value ? h('p', { class: 'hint link-status' }, t.linkSearching) : null,
          ]) : null,
        ])
      }
      if (editing.value && show) {
        const kind = editing.value
        const has = present.value
        const list = languages.value
        const open = kind === 'lang' && list.length > 0 && !draftError.value
        const optionId = (i: number): string => `pz-lang-opt-${String(i)}`
        const empty = draft.value.trim() === ''
        return h('div', { ...common, role: 'group', 'aria-label': t.formats[kind] ?? kind }, [
          h('input', {
            class: 'field', type: 'text', value: draft.value, autocomplete: 'off', spellcheck: kind === 'abbr' ? 'true' : 'false',
            'aria-label': kind === 'abbr' ? t.abbrLabel : t.langLabel, placeholder: kind === 'abbr' ? t.abbrPlaceholder : t.langPlaceholder,
            ...(kind === 'abbr' ? { maxlength: 1000 } : {
              role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'pz-lang-list',
              'aria-activedescendant': open && activeLang.value >= 0 ? optionId(activeLang.value) : undefined,
            }),
            'aria-invalid': draftError.value ? 'true' : undefined, 'aria-describedby': draftError.value ? 'pz-format-error' : undefined,
            onInput: (e: Event) => { draft.value = (e.target as HTMLInputElement).value; draftError.value = false; activeLang.value = -1 },
            onKeydown: (e: KeyboardEvent) => {
              if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault()
                activeLang.value = (activeLang.value + (e.key === 'ArrowDown' ? 1 : -1) + list.length + 1) % (list.length + 1)
                if (activeLang.value === list.length) activeLang.value = -1
              }
              if (e.key === 'Enter') { e.preventDefault(); applyField(kind === 'lang' ? chosenLanguage() : draft.value) }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeField(true) }
            },
          }),
          h('button', { type: 'button', class: 'btn btn-add', disabled: empty, onClick: () => { applyField(kind === 'lang' ? chosenLanguage() : draft.value) } }, t.applyFormat),
          has ? h('button', { type: 'button', class: 'btn btn-icon', 'aria-label': t.remove, title: t.remove, onClick: () => { withField((ff) => { ff.removeFormat(kind) }, kind); closeField(true) } }, icon('trash')) : null,
          h('button', { type: 'button', class: 'btn btn-icon', 'aria-label': t.cancel, title: t.cancel, onClick: () => { closeField(true) } }, icon('close')),
          draftError.value ? h('p', { class: 'bubble-error', id: 'pz-format-error', role: 'alert' }, t.langInvalid) : null,
          open ? h('div', { class: 'link-results' }, h('ul', { id: 'pz-lang-list', role: 'listbox', 'aria-label': t.langSuggestions }, list.map((l, i) => h('li', {
            id: optionId(i), role: 'option', class: ['link-opt', i === activeLang.value && 'is-active'], 'aria-selected': i === activeLang.value ? 'true' : 'false',
            onMousedown: (e: MouseEvent) => { e.preventDefault() },
            onClick: () => { applyField(l.code) },
          }, [h('span', { class: 'link-title' }, l.name), h('span', { class: 'link-url' }, l.code)])))) : null,
        ])
      }
      // At a bare caret the bubble is a pointer convenience, as the tools under the pointer are: plain buttons out of
      // the Tab order (a toolbar's roving focus would put one back) and hidden from assistive technology. The keyboard
      // reaches its actions by selecting the words and Alt+F10.
      const bare = props.placement === 'bubble' && !hasRange.value && !ui.linking.value && editing.value === null
      const tb = (attrs: Record<string, unknown>, kids: () => VNode | (VNode | string | null)[] | string): VNode =>
        (bare ? h('button', { type: 'button', ...attrs, tabindex: -1, 'aria-hidden': 'true' }, kids()) : h(ToolbarButton, attrs, kids))
      /** Text colour from the host's palette, and highlight: one menu, as the colours belong together. */
      const colorMenu = (): VNode | null => {
        const palette = can('color') ? ui.palette : []
        if (palette.length === 0 && !can('highlight')) return null
        const value = markFor('color')?.attrs?.color
        const now = palette.find((c) => c.name === value)
        const setColor = (name: string): void => {
          withField((ff) => { if (name === '') ff.removeFormat('color'); else ff.setFormat({ type: 'color', attrs: { color: name } }) })
        }
        // A long palette as a grid of swatches, the name of the one under the pointer or focus below it.
        const grid = palette.length > SWATCH_LIST_MAX
        const swatch = (name: string, label: string, cls: string): VNode => grid
          ? h(DropdownMenuRadioItem, {
            value: name, textValue: label, class: 'sw-tile', 'aria-label': label, title: label,
            onFocus: () => { colorName.value = label },
          }, () => h('span', { class: ['sw-dot', cls], 'aria-hidden': 'true' }))
          : h(DropdownMenuRadioItem, { value: name, class: 'btn' }, () => [
            h('span', { class: ['sw-dot', cls], 'aria-hidden': 'true' }), h('span', { class: 'menu-text' }, label),
            h(DropdownMenuItemIndicator, { asChild: true }, () => icon('check')),
          ])
        /** The menu moves up and down only; in the grid the arrows move by row and column. Letters still jump by name. */
        const gridKeys = (e: KeyboardEvent): void => {
          const tiles = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
          const to = gridStep(e.key, tiles.indexOf(e.target as HTMLElement), tiles.length, t.dir === 'rtl')
          if (to === null || tiles.indexOf(e.target as HTMLElement) < 0) return
          e.preventDefault()
          e.stopPropagation()
          tiles[to]?.focus()
        }
        return h(DropdownMenuRoot, { modal: false, 'onUpdate:open': () => { colorName.value = null } }, () => [
          h(DropdownMenuTrigger, { asChild: true }, () => tb({
            class: 'btn btn-icon', 'aria-label': now ? `${t.color}: ${now.label}` : t.color, title: t.color,
          }, () => h('span', { class: 'fmt-a', 'aria-hidden': 'true' }, [h('span', { class: 'fmt-glyph' }, 'A'), h('span', { class: ['fmt-bar', now && `pz-color-${now.name}`] })]))),
          h(DropdownMenuContent, {
            class: 'pop pop-menu', side: props.placement === 'touch' ? 'top' : 'bottom', align: 'start', sideOffset: 6, collisionPadding: 8,
            onCloseAutoFocus: (e: Event) => { e.preventDefault(); ui.focusText() },
            onKeypress: keepTextFromMenu,
          }, () => [
            palette.length > 0 ? h(DropdownMenuRadioGroup, {
              modelValue: now?.name ?? '', 'onUpdate:modelValue': (v: unknown) => { setColor(typeof v === 'string' ? v : '') },
              ...(grid ? { class: 'sw-grid', 'aria-label': t.color, onKeydown: gridKeys } : {}),
            }, () => [swatch('', t.colorDefault, 'sw-default'), ...palette.map((c) => swatch(c.name, c.label, `pz-color-${c.name}`))]) : null,
            grid ? h('p', { class: 'hint sw-name', 'aria-hidden': 'true' }, colorName.value ?? now?.label ?? t.colorDefault) : null,
            palette.length > 0 && can('highlight') ? h('div', { class: 'rule', role: 'separator' }) : null,
            can('highlight') ? h(DropdownMenuCheckboxItem, {
              class: 'btn', modelValue: active.value.has('highlight'), 'onUpdate:modelValue': () => { toggle('highlight') },
            }, () => [
              h('span', { class: 'fmt-sample fmt-highlight', 'aria-hidden': 'true' }, 'ab'), h('span', { class: 'menu-text' }, t.formats.highlight ?? 'highlight'),
              h(DropdownMenuItemIndicator, { asChild: true }, () => icon('check')),
            ]) : null,
          ]),
        ])
      }
      const pressed = (type: string) => ({ 'aria-pressed': active.value.has(type) ? 'true' : 'false', class: ['btn', 'btn-icon', active.value.has(type) && 'is-on'] })
      const can = (type: string): boolean => f?.allows(type) ?? false
      const buttons = [
        can('bold') ? tb({ ...pressed('bold'), 'aria-label': t.bold, title: t.bold, onClick: () => { toggle('bold') } }, () => h('span', { class: 'fmt-glyph', 'aria-hidden': 'true' }, 'B')) : null,
        can('italic') ? tb({ ...pressed('italic'), 'aria-label': t.italic, title: t.italic, onClick: () => { toggle('italic') } }, () => h('span', { class: 'fmt-glyph fmt-glyph-i', 'aria-hidden': 'true' }, 'I')) : null,
        can('link') ? tb({ class: ['btn', active.value.has('link') && 'is-on'], 'aria-pressed': active.value.has('link') ? 'true' : 'false', onClick: openLink }, () => [icon('link'), t.link]) : null,
        colorMenu(),
        h(DropdownMenuRoot, { modal: false }, () => [
          h(DropdownMenuTrigger, { asChild: true }, () => tb({ class: 'btn btn-icon', 'aria-label': t.moreFormats, title: t.moreFormats }, () => icon('more'))),
          h(DropdownMenuContent, {
            class: 'pop pop-menu', side: props.placement === 'touch' ? 'top' : 'bottom', align: 'end', sideOffset: 6, collisionPadding: 8,
            // Abbreviation and Language leave the focus in their field.
            // Abbreviation and Language leave the focus in their field, Picture in text in the picture panel.
            onCloseAutoFocus: (e: Event) => { e.preventDefault(); if (editing.value) focusInput(); else if (!ui.pictureNew.value) ui.focusText() },
            onKeypress: keepTextFromMenu,
          }, () => [
            ...MORE.filter(can).map((type) => h(DropdownMenuItem, {
              class: ['btn', active.value.has(type) && 'is-checked'], onSelect: () => { toggle(type) },
            }, () => [h('span', { class: `fmt-sample fmt-${type}`, 'aria-hidden': 'true' }, 'ab'), t.formats[type] ?? type, active.value.has(type) ? icon('check') : null])),
            ...(Object.keys(FIELDS) as FieldFormat[]).filter(can).map((kind) => h(DropdownMenuItem, {
              class: ['btn', active.value.has(kind) && 'is-checked'], onSelect: () => { openField(kind) },
            }, () => [
              h('span', { class: ['fmt-sample', `fmt-${kind}`], 'aria-hidden': 'true' }, kind === 'lang' ? icon('globe') : 'ab'),
              `${t.formats[kind] ?? kind}…`,
              active.value.has(kind) ? icon('check') : null,
            ])),
            // A picture in the text of this part; the picture panel asks which.
            can('image') && editor.selection.kind === 'text' ? h(DropdownMenuItem, {
              class: 'btn', 'data-pz-picture': '',
              onSelect: () => {
                const sel = editor.selection
                if (sel.kind !== 'text') return
                // At the start of the part: a picture in text always floats, so the text runs beside it from its first line.
                // The bar goes with its menu: the focus waits in the text until the picture panel takes it.
                ui.focusText()
                ui.pictureNew.value = { blockId: sel.blockId, field: sel.field, anchor: 0, focus: 0 }
              },
            }, () => [h('span', { class: 'fmt-sample', 'aria-hidden': 'true' }, icon('image')), `${t.pictureInText}…`]) : null,
            // Plugins' buttons: a format of theirs to toggle, or an action on the selected text.
            ...ui.toolbarItems.filter((item) => item.format === undefined || can(item.format)).map((item) => h(DropdownMenuItem, {
              class: ['btn', item.format !== undefined && active.value.has(item.format) && 'is-checked'], 'data-pz-item': item.id,
              onSelect: () => { if (item.format !== undefined) toggle(item.format); else withField((ff) => { item.run?.(ff, editor) }) },
            }, () => [item.title(editor.strings.lang), item.format !== undefined && active.value.has(item.format) ? icon('check') : null])),
            h('div', { class: 'rule', role: 'separator' }),
            h(DropdownMenuItem, { class: 'btn', onSelect: () => { withField((ff) => { ff.clearFormatting() }) } }, () => [icon('close'), t.clearFormatting]),
          ]),
        ]),
      ]
      // The buttons are hidden, not the bar: a menu opened from one renders inside it and must stay reachable.
      if (bare) return h('div', common, buttons)
      return h(ToolbarRoot, { ...common, 'aria-label': t.formatBar, dir: t.dir, loop: true }, () => [
        ...buttons,
        props.placement === 'touch' && ui.part.value !== null ? [
          h('span', { class: 'sep', 'aria-hidden': 'true' }),
          h(ToolbarButton, { class: 'btn btn-icon', 'aria-label': t.partSettings, title: t.partSettingsTitle, onClick: () => { ui.options.value = ui.part.value } }, () => icon('sliders')),
          h(ToolbarButton, { class: 'btn btn-icon', 'aria-label': t.addBelow, title: t.addBelowTitle, onClick: () => { const p = ui.part.value; if (p) ui.add.value = { kind: 'part', id: p } } }, () => icon('plus')),
        ] : null,
      ])
    }
  },
})
