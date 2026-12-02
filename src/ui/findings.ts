/**
 * The checker's findings, kept fresh while the text changes: after a pause, so typing never runs the rules.
 * One per interface; the status line's count, the panel and the marks in the text share it. Apart from the
 * panel and the marks, which load on use.
 */
import { shallowRef, type Ref } from 'vue'
import type { Editor, Finding } from '../editor/editor'

export interface Findings { readonly findings: Ref<readonly Finding[]>; refresh: () => void; stop: () => void }

export function useFindings(editor: Editor): Findings {
  const findings = shallowRef<readonly Finding[]>([])
  let timer: ReturnType<typeof setTimeout> | undefined
  const refresh = (): void => { clearTimeout(timer); timer = undefined; findings.value = editor.check({ current: true }) }
  const later = (): void => { clearTimeout(timer); timer = setTimeout(refresh, 600) }
  const offs = [editor.on('change', later), editor.on('selection', later)]
  refresh()
  return { findings, refresh, stop: () => { clearTimeout(timer); for (const off of offs) off() } }
}
