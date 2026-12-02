/**
 * A picture inside the text (an inline object, decision 0007). Selected on its
 * own (a click on it, or Shift and an arrow over it), it opens this panel by the
 * picture: its description, the text around it, a link, Replace, Make it a
 * picture part when it is alone in its paragraph, and Remove. Picture in text
 * (More formatting) opens it first to choose the picture: from the host's
 * library, by an upload, or by its web address (decision 0022).
 *
 * Nothing here writes inside a field: every change is a change of the part's text through the
 * editor, as the part options make theirs, so the focus stays in the panel.
 * The panel keeps the focus in the text unless it is asked for (Alt+F10, Go to
 * from the check, a new picture), so selecting a picture never moves the caret away.
 */
import { type VNode, computed, defineComponent, h, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { PopoverContent, PopoverRoot } from 'reka-ui'
import type { Editor } from '../editor/editor'
import { caret } from '../editor/selection'
import { parseStyle } from '../model/css'
import { type FormatAttrs, type Mark, type RichTextValue, checkFormatAttrs, deleteRange, insertObject, setObjectAttrs } from '../model/richtext'
import { safeUrl } from '../model/url'
import { domPointToOffset } from '../richtext/dom'
import { useUi, track } from './context'
import { Seg, TextInput } from './controls'
import { icon } from './icons'
import { measure } from './parts'

interface Target { readonly blockId: string; readonly field: string; readonly at: number }
interface Upload { readonly name: string; readonly abort: AbortController }

/** The picture the text selection is, when it is exactly one picture inside a text. */
export function selectedPicture(editor: Editor): (Target & { readonly attrs: FormatAttrs }) | null {
  const s = editor.selection
  if (s.kind !== 'text' || Math.abs(s.focus - s.anchor) !== 1) return null
  const at = Math.min(s.anchor, s.focus)
  const object = editor.field(s.blockId, s.field)?.objectAt(at)
  return object?.type === 'image' ? { blockId: s.blockId, field: s.field, at, attrs: object.attrs ?? {} } : null
}

/** The `<img>` of the picture at `at` in a field's element (the field draws one per picture). */
function pictureElement(field: HTMLElement, at: number): HTMLElement | null {
  for (const img of field.querySelectorAll('img')) {
    const parent = img.parentNode
    if (parent && domPointToOffset(field, parent, [...parent.childNodes].indexOf(img)) === at) return img
  }
  return null
}

/** The side a picture floats to: its `float`, or in legacy HTML a float written in its style (left is the start). */
/** The attributes without `keys`. */
function without(a: FormatAttrs, ...keys: string[]): FormatAttrs {
  return Object.fromEntries(Object.entries(a).filter(([k]) => !keys.includes(k)))
}

function floatOf(a: FormatAttrs): '' | 'start' | 'end' {
  if (a.float === 'start' || a.float === 'end') return a.float
  const side = parseStyle(a.style ?? null).get('float')?.trim().toLowerCase()
  return side === 'left' ? 'start' : side === 'right' ? 'end' : ''
}

export const PicturePanel = defineComponent({
  name: 'ProzaPicturePanel',
  setup() {
    const ui = useUi()
    const { editor, t } = ui
    const target = shallowRef<Target | null>(null)
    /** Choose: the panel asks for a picture, to put in the text (Picture in text) or in place of this one (Replace). */
    const choosing = ref(false)
    /** The panel's element: the popover renders through a portal, so it is looked up, not referenced. */
    const panel = (): HTMLElement | null => (ui.work.value?.getRootNode() as Document | ShadowRoot | undefined)?.querySelector<HTMLElement>('.pop-pic') ?? null
    const uploading = shallowRef<Upload | null>(null)
    // A function, so a check after a wait reads the upload as it is then.
    const currentUpload = (): Upload | null => uploading.value
    const address = ref('')
    const addressError = ref(false)
    const fileInput = ref<HTMLInputElement>()

    const picked = computed(() => { track(editor.revision.value, editor.selectionRef.value); return selectedPicture(editor) })
    const attrs = computed((): FormatAttrs | null => {
      track(editor.revision.value)
      const tg = target.value
      return tg ? editor.field(tg.blockId, tg.field)?.objectAt(tg.at)?.attrs ?? null : null
    })
    const panelHasFocus = (): boolean => {
      const el = panel()
      const active = (el?.getRootNode() as Document | ShadowRoot | undefined)?.activeElement
      return !!el && !!active && el.contains(active)
    }
    /** The panel is to take the focus when it opens: asked for (Alt+F10 aside), a new picture, Go to from the check. */
    let focusOnOpen = false
    /** The description, or the web address when choosing: the field the author came for. */
    const focusFirst = (): void => {
      void nextTick(() => {
        const el = panel()
        ;(el?.querySelector<HTMLElement>('textarea') ?? el?.querySelector<HTMLElement>('input:not([type="file"])') ?? el?.querySelector<HTMLElement>('button'))?.focus()
      })
    }

    const close = (refocus: boolean): void => {
      uploading.value?.abort.abort()
      uploading.value = null
      const tg = target.value
      const fresh = ui.pictureNew.value
      target.value = null
      choosing.value = false
      ui.pictureNew.value = null
      address.value = ''
      addressError.value = false
      if (!refocus || !tg) return
      // Back to the text: after the picture, or where the new one would have gone.
      if (fresh) editor.select({ kind: 'text', blockId: fresh.blockId, field: fresh.field, anchor: fresh.anchor, focus: fresh.focus })
      else editor.select(caret(tg.blockId, tg.field, tg.at + 1))
      ui.focusText()
    }

    watch(picked, (p) => {
      if (p) {
        if (ui.pictureNew.value !== null) return
        target.value = p
        choosing.value = false
        if (ui.pictureFocus.value) { ui.pictureFocus.value = false; focusOnOpen = true; focusFirst() }
        return
      }
      // The caret moved on in the text: the panel goes, unless the author is working in it.
      if (target.value && !choosing.value && !panelHasFocus()) close(false)
    })
    watch(ui.pictureNew, (n) => {
      if (!n) return
      target.value = { blockId: n.blockId, field: n.field, at: Math.min(n.anchor, n.focus) }
      choosing.value = true
      focusOnOpen = true
      focusFirst()
    })
    // The picture went (undo, another author's change): so does its panel.
    watch(attrs, (a) => { if (!a && target.value && !choosing.value) close(false) })
    // Leaving the editor closes the panel. While a picture is being chosen the focus can pass through the page
    // for a moment (the menu that asked gives it back to a button that is gone); a click elsewhere still closes it.
    // Checked once the focus has settled: closing popovers (the check's Go to) pass it through the page on the way to the text.
    watch(ui.focused, (on) => { if (!on) setTimeout(() => { if (!ui.focused.value && !choosing.value) close(false) }, 0) })

    // A click on a picture in the text selects it: engines disagree on what a click on an image in editable text does.
    const onClick = (e: MouseEvent): void => {
      const img = e.target instanceof HTMLImageElement ? e.target : null
      const fieldEl = img?.closest<HTMLElement>('[data-field]')
      const blockId = fieldEl?.closest<HTMLElement>('[data-block]')?.dataset.block
      const field = fieldEl?.dataset.field
      if (!img || !fieldEl || !blockId || !field || editor.readOnly.value) return
      const parent = img.parentNode
      const at = parent ? domPointToOffset(fieldEl, parent, [...parent.childNodes].indexOf(img)) : null
      if (at === null) return
      editor.select({ kind: 'text', blockId, field, anchor: at, focus: at + 1 })
    }
    watch(ui.work, (work, old) => {
      old?.removeEventListener('click', onClick)
      work?.addEventListener('click', onClick)
    }, { immediate: true })
    onBeforeUnmount(() => { ui.work.value?.removeEventListener('click', onClick); uploading.value?.abort.abort() })

    // --- Changes, each one undo step of the field
    const fieldOf = (tg: Target) => editor.field(tg.blockId, tg.field)
    /** The part's text with `change` applied, as one undo step. */
    const write = (change: (value: RichTextValue) => RichTextValue): boolean => {
      const tg = target.value
      const f = tg && fieldOf(tg)
      if (!tg || !f) return false
      const next = change(f.value)
      return next !== f.value && editor.setAttrs(tg.blockId, { [tg.field]: next })
    }
    const update = (next: FormatAttrs): void => {
      const tg = target.value
      const clean = checkFormatAttrs('image', next, editor.formats)
      if (tg && clean) write((v) => setObjectAttrs(v, tg.at, clean, editor.formats))
    }
    const setFloat = (side: string): void => {
      const a = attrs.value
      if (!a) return
      const rest = without(a, 'float', 'style')
      // A float written in a legacy style gives way to the option, which writes its own.
      const kept = a.style === undefined ? '' : [...parseStyle(a.style)].filter(([p]) => p !== 'float').map(([p, v]) => `${p}: ${v}`).join('; ')
      update({ ...rest, ...(kept !== '' ? { style: kept } : {}), ...(side === 'start' || side === 'end' ? { float: side } : {}) })
    }
    const remove = (): void => {
      const tg = target.value
      if (!tg || !write((v) => deleteRange(v, tg.at, tg.at + 1, editor.formats))) return
      close(false)
      editor.select(caret(tg.blockId, tg.field, tg.at))
      ui.focusText()
      editor.announce(t.pictureRemoved)
    }
    const toPart = computed(() => {
      track(editor.revision.value)
      const tg = target.value
      return tg ? editor.transformsFor([tg.blockId]).find((x) => x.transform.id === 'core/image/from-text') ?? null : null
    })
    const link = (): void => {
      const tg = target.value
      if (!tg) return
      editor.select({ kind: 'text', blockId: tg.blockId, field: tg.field, anchor: tg.at, focus: tg.at + 1 })
      ui.linking.value = true
    }

    /** A picture chosen: put in the text at the remembered place, or in place of the one selected. */
    const place = (result: { readonly url: string; readonly width?: number; readonly height?: number }, was: unknown): void => {
      const tg = target.value
      const f = tg && fieldOf(tg)
      const src = safeUrl(result.url)
      if (!tg || !f) return
      if (!src) { addressError.value = true; return }
      // The text changed while the picture was on its way: it would land somewhere else.
      if (f.value !== was) { editor.announce(t.attachmentStale, 'assertive'); close(true); return }
      const size = result.width && result.height ? { width: String(result.width), height: String(result.height) } : {}
      const fresh = ui.pictureNew.value
      if (fresh) {
        // A picture in text always has the text beside it, at the end of the line unless the author says otherwise.
        const picture: Mark = { type: 'image', attrs: { src, alt: '', float: 'end', ...size } }
        if (!write((v) => insertObject(v, tg.at, tg.at, picture, editor.formats))) return
        ui.pictureNew.value = null
      } else {
        update({ ...without(attrs.value ?? {}, 'width', 'height'), src, ...size })
        focusFirst()
      }
      choosing.value = false
      address.value = ''
      editor.select({ kind: 'text', blockId: tg.blockId, field: tg.field, anchor: tg.at, focus: tg.at + 1 }, 'edit', { keepFocus: true })
      focusFirst()
      editor.announce(t.media.image.added)
    }
    const fromLibrary = (): void => {
      const tg = target.value
      const was = tg && fieldOf(tg)?.value
      ui.attachments.request('image', (got) => {
        if (got) place(got.result, was)
        else focusFirst()
      })
    }
    const fromDevice = async (file: File): Promise<void> => {
      const tg = target.value
      const was = tg && fieldOf(tg)?.value
      if (!tg) return
      const abort = new AbortController()
      uploading.value = { name: file.name, abort }
      const result = await ui.uploads.upload('image', file, 'picker', tg.blockId, abort.signal)
      // Cancelled, or the panel closed, while it uploaded.
      if (currentUpload()?.abort !== abort) return
      uploading.value = null
      if (result) place(result, was)
      else focusFirst()
    }

    // --- The panel
    const choose = (): (VNode | null)[] => {
      const up = uploading.value
      const tg = target.value
      const was = tg && fieldOf(tg)?.value
      return [
        h('p', { class: 'lab' }, t.media.image.choose),
        up ? h('div', { class: 'row pic-upload', role: 'status' }, [
          h('span', { class: 'hint' }, t.uploading(up.name)),
          h('button', { type: 'button', class: 'btn btn-s btn-line', onClick: () => { up.abort.abort(); uploading.value = null; editor.announce(t.uploadCancelled); focusFirst() } }, t.cancel),
        ]) : h('div', { class: 'pic-sources' }, [
          ui.attachments.available ? h('button', { type: 'button', class: 'btn btn-s btn-line', onClick: fromLibrary }, t.fromLibrary) : null,
          ui.uploads.available ? h('button', { type: 'button', class: 'btn btn-s btn-line', onClick: () => { fileInput.value?.click() } }, t.fromDevice) : null,
          h('input', {
            ref: fileInput, type: 'file', accept: 'image/*', hidden: true, tabindex: -1, 'aria-hidden': 'true',
            onChange: (e: Event) => { const input = e.target as HTMLInputElement; const file = input.files?.[0]; input.value = ''; if (file) void fromDevice(file) },
          }),
        ]),
        h('form', {
          class: 'row pic-address',
          onSubmit: (e: Event) => { e.preventDefault(); if (address.value.trim() !== '') place({ url: address.value.trim() }, was) },
        }, [
          h('input', {
            // Text, not url: the browser's own check refuses an address on the same site (/uploads/a.jpg); safeUrl decides.
            class: 'field', type: 'text', inputmode: 'url', value: address.value, 'aria-label': t.media.image.address, placeholder: t.addressPlaceholder,
            autocomplete: 'off', spellcheck: 'false', 'aria-invalid': addressError.value ? 'true' : undefined, 'aria-describedby': addressError.value ? 'pz-pic-error' : undefined,
            onInput: (e: Event) => { address.value = (e.target as HTMLInputElement).value; addressError.value = false },
          }),
          h('button', { type: 'submit', class: 'btn btn-s btn-add', disabled: address.value.trim() === '' }, t.addAddress),
        ]),
        addressError.value ? h('p', { class: 'hint is-error', id: 'pz-pic-error', role: 'alert' }, t.addressInvalid) : null,
        h('div', { class: 'pic-actions' }, [
          h('button', {
            type: 'button', class: 'btn btn-s',
            onClick: () => { if (ui.pictureNew.value) close(true); else { choosing.value = false; focusFirst() } },
          }, t.cancel),
        ]),
      ]
    }

    const edit = (a: FormatAttrs): (VNode | null)[] => {
      const side = floatOf(a)
      const [left, right] = t.dir === 'rtl' ? ['end', 'start'] : ['start', 'end']
      const turn = toPart.value
      return [
        h(TextInput, {
          label: t.description, value: a.alt ?? '', hint: t.descriptionHint, placeholder: t.descriptionPlaceholder, rows: 2,
          onCommit: (v: string) => { update({ ...a, alt: v }) },
        }),
        h('div', { class: 'row' }, [
          h('span', { class: 'lab' }, t.wrap),
          // No None: a picture in the line would stand in the middle of a sentence. One without a side
          // (older content) keeps its place until the author picks one.
          h(Seg, {
            label: t.wrap, value: side,
            options: [
              { value: left, label: t.wrapNames.left, icon: 'alignStart' as const },
              { value: right, label: t.wrapNames.right, icon: 'alignEnd' as const },
            ],
            onPick: (v: string | number) => { setFloat(String(v)) },
          }),
        ]),
        h('div', { class: 'pic-actions' }, [
          h('button', { type: 'button', class: 'btn btn-s btn-line', onClick: link }, [icon('link'), t.link]),
          h('button', { type: 'button', class: 'btn btn-s btn-line', onClick: () => { choosing.value = true; focusFirst() } }, [icon('swap'), t.media.image.replace]),
          turn ? h('button', {
            type: 'button', class: 'btn btn-s btn-line', 'data-pz-turn': turn.transform.id,
            onClick: () => { const change = turn.change; close(false); editor.apply(change) },
          }, t.toPicturePart) : null,
          h('button', { type: 'button', class: 'btn btn-s btn-icon', 'aria-label': t.remove, title: t.remove, onClick: remove }, icon('trash')),
        ]),
      ]
    }

    // The picture's ring: drawn by this panel beside the field, never inside it.
    const ring = computed(() => {
      track(editor.revision.value, editor.selectionRef.value)
      const tg = target.value
      const work = ui.work.value
      const el = tg && !choosing.value ? fieldOf(tg)?.element : null
      const img = el && tg ? pictureElement(el, tg.at) : null
      return img && work ? measure(img, work) : null
    })

    return () => {
      const tg = target.value
      const a = attrs.value
      const open = tg !== null && (choosing.value || a !== null)
      const f = tg ? fieldOf(tg) : undefined
      const img = f && tg && !choosing.value ? pictureElement(f.element, tg.at) : null
      // A new picture has no element yet: the panel stands by the place it will go.
      const reference = img ?? (f ? { getBoundingClientRect: () => f.selectionRects()[0] ?? f.element.getBoundingClientRect() } : undefined)
      const r = ring.value
      return [
        r ? h('div', {
          class: 'pic-ring', 'aria-hidden': 'true',
          style: { insetBlockStart: `${String(r.top)}px`, blockSize: `${String(r.height)}px`, insetInlineStart: `${String(r.start)}px`, inlineSize: `${String(r.end - r.start)}px` },
        }) : null,
        h(PopoverRoot, { open, 'onUpdate:open': (v: boolean) => { if (!v) close(false) } }, () => (open ? h(PopoverContent, {
          ...(reference ? { reference } : {}),
          side: 'bottom', align: 'start', sideOffset: 8, collisionPadding: 8,
          class: 'pop pop-pic', role: 'dialog', 'aria-label': t.pictureInText, dir: t.dir,
          // The text keeps the focus unless the panel was asked for.
          onOpenAutoFocus: (e: Event) => { e.preventDefault(); if (focusOnOpen) { focusOnOpen = false; focusFirst() } },
          onCloseAutoFocus: (e: Event) => { e.preventDefault() },
          // Escape here closes the panel only: the editor would take it as leaving the text for its part.
          onEscapeKeyDown: (e: Event) => { e.preventDefault() },
          onKeydown: (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true) } },
          // A click or the focus in the text moves the caret there, and the panel follows the selection;
          // anywhere else on the page closes it.
          onInteractOutside: (e: CustomEvent<{ originalEvent: Event }>) => {
            const at = e.detail.originalEvent.target
            const root = ui.work.value?.getRootNode()
            if (at instanceof Node && root?.contains(at)) e.preventDefault()
          },
        }, () => (choosing.value || !a ? choose() : edit(a))) : null)),
      ]
    }
  },
})
