/**
 * Layout blocks and table output: exact HTML, responsive
 * modes, `sizes` from the column a picture is in, and the edits at the edges
 * of columns, fold-outs and buttons.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { applyOperations } from '../model/operations'
import { defaultFormats } from '../model/richtext'
import { DOC_VERSION, serializeDoc, validateDoc } from '../model/schema'
import { type Block, type Tree, blocksFromTree, treeFromBlocks } from '../model/tree'
import { type Change, type StructureContext, editingRegistry, fieldValue } from '../editor/editing'
import { en } from '../editor/locale-en'
import { type EditorSelection, NO_SELECTION, caret } from '../editor/selection'
import { isOpenContainer, mergeBackward, mergeForward, moveBlocks, moveBlocksTo, partAround, removeBlocks, splitBlock } from '../editor/structure'
import { render } from '../render/render'
import { coreRegistry } from './core'
import {
  addColumn, buttonEditing, buttonsEditing, columnEditing, columnsEditing, detailsEditing, groupEditing, setRatio, spacerEditing, takeColumnsApart, ungroup,
} from './layout-behaviour'
import { tableCellEditing, tableEditing, tableRowEditing } from './table-behaviour'
import { textEditing } from './text-behaviour'
import { columnsTransforms, groupTransforms } from './transforms'

const editing = editingRegistry([...textEditing, columnsEditing, columnEditing, groupEditing, detailsEditing, buttonsEditing, buttonEditing, spacerEditing, tableEditing, tableRowEditing, tableCellEditing])
const rich = (text: string) => ({ text, formats: [] })
const p = (id: string, text: string): Block => ({ id, type: 'core/paragraph', attrs: { content: rich(text) } })
const html = (...blocks: unknown[]): string => render({ version: 1, blocks }, coreRegistry)

function tree(...blocks: Block[]): Tree {
  const { doc, issues } = validateDoc({ version: DOC_VERSION, blocks }, coreRegistry)
  expect(issues).toEqual([])
  return treeFromBlocks(doc.blocks)
}

let n = 0
function ctx(t: Tree, selection: EditorSelection = NO_SELECTION): StructureContext {
  return { tree: t, schemas: coreRegistry, editing, formats: defaultFormats, strings: en, createId: () => `n${++n}`, current: selection.kind === 'text' ? selection.blockId : null, selection }
}

function apply(t: Tree, change: Change | null): Tree {
  expect(change).not.toBeNull()
  const after = applyOperations(t, change!.ops).tree
  const { issues } = validateDoc(serializeDoc({ version: DOC_VERSION, blocks: blocksFromTree(after) }, coreRegistry), coreRegistry)
  expect(issues).toEqual([])
  return after
}

const cols = (ratio: string, ...columns: Block[][]): Block => ({ id: 'cs', type: 'core/columns', attrs: { ratio }, children: columns.map((kids, i) => ({ id: `c${i}`, type: 'core/column', attrs: {}, children: kids })) })

describe('layout output', () => {
  it('columns are a grid from a ratio preset; a picture in a column gets sizes for its share', () => {
    expect(html(cols('2-1', [p('a', 'One')], [{ id: 'i', type: 'core/image', attrs: { src: '/a.jpg', alt: 'A', srcset: '/a.jpg 800w' } }])))
      .toBe('<div class="pz-columns pz-layout-2-1"><div class="pz-column"><p>One</p></div><div class="pz-column"><figure class="pz-image pz-width-l">'
        + '<img src="/a.jpg" alt="A" srcset="/a.jpg 800w" sizes="(max-width: 600px) 100vw, (max-width: 720px) 33vw, 240px" loading="lazy" decoding="async"></figure></div></div>')
  })

  it('group, fold-out, buttons and space', () => {
    expect(html({ id: 'g', type: 'core/group', attrs: { look: 'panel', tag: 'aside' }, children: [p('a', 'Note')] })).toBe('<aside class="pz-group pz-look-panel"><p>Note</p></aside>')
    expect(html({ id: 'd', type: 'core/details', attrs: { summary: rich('Delivery?'), open: true }, children: [p('a', 'Fridays')] }))
      .toBe('<details class="pz-details" open><summary>Delivery?</summary><div class="pz-details-body"><p>Fridays</p></div></details>')
    expect(html({ id: 'b', type: 'core/buttons', attrs: {}, children: [
      { id: 'x', type: 'core/button', attrs: { text: rich('Book'), href: '/book', newWindow: true } },
      { id: 'y', type: 'core/button', attrs: { text: rich('No link'), look: 'line' } },
    ] })).toBe('<div class="pz-buttons"><a class="pz-button pz-button-fill" href="/book" target="_blank" rel="noopener">Book</a></div>')
    expect(html({ id: 's', type: 'core/spacer', attrs: { height: 'l' } })).toBe('<div class="pz-spacer pz-space-l" aria-hidden="true"></div>')
  })

  it('wide and full go on parts of the page only, never inside columns', () => {
    expect(html({ id: 'i', type: 'core/image', attrs: { src: '/a.jpg', bleed: 'wide' } })).toContain('class="pz-image pz-width-l pz-bleed-wide"')
    expect(html({ id: 'g', type: 'core/group', attrs: {}, children: [{ id: 'i', type: 'core/image', attrs: { src: '/a.jpg', bleed: 'full' } }] })).not.toContain('pz-bleed')
  })

  it('a column outside columns, or a button outside buttons, does not load as one', () => {
    const { issues } = validateDoc({ version: 1, blocks: [{ id: 'c', type: 'core/column', attrs: {}, children: [] }, { id: 'b', type: 'core/button', attrs: {} }] }, coreRegistry)
    expect(issues.map((i) => i.message)).toEqual(['core/column must be inside core/columns; kept as an unsupported block', 'core/button must be inside core/buttons; kept as an unsupported block'])
  })
})

describe('table output', () => {
  const cell = (id: string, text: string, attrs: Record<string, unknown> = {}): Block => ({ id, type: 'core/table-cell', attrs, children: [p(`${id}p`, text)] })
  const tbl = (mode: string, rows: Block[][]): unknown => ({ id: 't', type: 'core/table', attrs: { mode, caption: rich('Prices') }, children: rows.map((cells, i) => ({ id: `r${i}`, type: 'core/table-row', attrs: {}, children: cells })) })

  it('stacked: explicit roles keep the table a table, each value carries its header for the card', () => {
    expect(html(tbl('stack', [[cell('a', 'Item', { header: true, scope: 'col' }), cell('b', 'Price', { header: true, scope: 'col' })], [cell('c', 'Tea'), cell('d', '3 €')]])))
      .toBe('<div class="pz-table pz-table-stack" role="region" tabindex="0" aria-label="Prices"><table role="table"><caption>Prices</caption><tbody role="rowgroup">'
        + '<tr role="row"><th scope="col" role="columnheader">Item</th><th scope="col" role="columnheader">Price</th></tr>'
        + '<tr role="row"><td role="cell" data-pz-label="Item">Tea</td><td role="cell" data-pz-label="Price">3 €</td></tr></tbody></table></div>')
  })

  it('a table with merged cells is never stacked', () => {
    const out = html(tbl('stack', [[cell('a', 'Both', { colspan: 2 })], [cell('c', 'x'), cell('d', 'y')]]))
    expect(out).not.toContain('pz-table-stack')
    expect(out).toContain('<td colspan="2">Both</td>')
  })
})

describe('edges of layout parts', () => {
  it('Backspace at the start of a column does not join it to the column before', () => {
    const t = tree(cols('1-1', [p('a', 'One')], [p('b', 'Two')]))
    expect(mergeBackward(ctx(t), 'b', 'content')).toBeNull()
    expect(mergeForward(ctx(t), 'a', 'content')).toBeNull()
  })

  it('Enter after a fold-out title starts its content; Backspace at the content start joins the title', () => {
    let t = tree({ id: 'd', type: 'core/details', attrs: { summary: rich('Title') }, children: [p('a', 'Body')] })
    const enter = splitBlock(ctx(t), 'd', 'summary', rich('Title'), rich(''))
    t = apply(t, enter)
    expect(t.children.get('d')!.map((id) => fieldValue(t.nodes.get(id)!, 'content').text)).toEqual(['', 'Body'])
    t = apply(t, removeBlocks(ctx(t), [t.children.get('d')![0]!]))
    t = apply(t, mergeBackward(ctx(t), 'a', 'content'))
    expect(fieldValue(t.nodes.get('d')!, 'summary').text).toBe('TitleBody')
    // A fold-out is never left without content.
    expect(t.children.get('d')).toHaveLength(1)
  })

  it('Enter in an empty last button leaves the buttons for a text after them', () => {
    let t = tree(
      { id: 'bs', type: 'core/buttons', attrs: {}, children: [{ id: 'x', type: 'core/button', attrs: { text: rich('Go'), href: '/' } }, { id: 'y', type: 'core/button', attrs: {} }] },
    )
    const change = splitBlock(ctx(t, caret('y', 'text', 0)), 'y', 'text', rich(''), rich(''))
    t = apply(t, change)
    expect(blocksFromTree(t).map((b) => b.type)).toEqual(['core/buttons', 'core/paragraph'])
    expect(t.children.get('bs')).toEqual(['x'])
    expect(change!.selection.kind).toBe('text')
  })

  it('a new ratio adds columns, or moves the parts of columns no longer needed into the last one kept', () => {
    let t = tree(cols('1-1-1', [p('a', 'One')], [p('b', 'Two')], [p('c', 'Three')]))
    t = apply(t, setRatio(ctx(t), 'cs', '1-1'))
    expect(t.children.get('cs')).toHaveLength(2)
    expect(t.children.get('c1')!.map((id) => fieldValue(t.nodes.get(id)!, 'content').text)).toEqual(['Two', 'Three'])
    t = apply(t, setRatio(ctx(t), 'cs', '1-1-1-1'))
    expect(t.children.get('cs')).toHaveLength(4)
  })

  it('removing a column: the ratio follows the count, and one column left is unwrapped', () => {
    let t = tree(cols('1-1-1', [p('a', 'One')], [p('b', 'Two')], [p('c', 'Three')]))
    t = apply(t, removeBlocks(ctx(t), ['c2']))
    expect(t.nodes.get('cs')!.attrs.ratio).toBe('1-1')
    t = apply(t, removeBlocks(ctx(t), ['c1']))
    expect(blocksFromTree(t).map((b) => b.id)).toEqual(['a'])
  })

  it('a group taken apart leaves its parts in its place', () => {
    let t = tree(p('x', 'Before'), { id: 'g', type: 'core/group', attrs: {}, children: [p('a', 'One'), p('b', 'Two')] })
    t = apply(t, ungroup(ctx(t), 'g'))
    expect(blocksFromTree(t).map((b) => b.id)).toEqual(['x', 'a', 'b'])
  })
})

const texts = (t: Tree, id: string | null): string[] => (id === null ? [...(t.children.get(null) ?? [])] : t.children.get(id) ?? [])
  .map((k) => { const n = t.nodes.get(k)!; return n.type === 'core/paragraph' ? fieldValue(n, 'content').text : n.id })
const group = (id: string, ...kids: Block[]): Block => ({ id, type: 'core/group', attrs: {}, children: kids })
const list = (id: string, ...items: string[]): Block => ({ id, type: 'core/list', attrs: {}, children: items.map((x) => ({ id: x, type: 'core/list-item', attrs: { content: rich(x) } })) })

describe('working inside containers (decision 0021)', () => {
  it('open containers, and the part around a block', () => {
    const cell = { id: 'tc', type: 'core/table-cell', attrs: {}, children: [p('tp', 'Cell')] }
    const t = tree(
      cols('1-1', [p('a', 'One')], [group('g', list('l', 'i1', 'i2'))]),
      { id: 't', type: 'core/table', attrs: {}, children: [{ id: 'tr', type: 'core/table-row', attrs: {}, children: [cell] }] },
      { id: 'bs', type: 'core/buttons', attrs: {}, children: [{ id: 'bt', type: 'core/button', attrs: { text: rich('Go') } }] },
      { id: 'd', type: 'core/details', attrs: { summary: rich('Title') }, children: [p('dp', 'Body')] },
    )
    const c = ctx(t)
    expect(['c0', 'g', 'd'].every((id) => isOpenContainer(c, id))).toBe(true)
    expect(['cs', 't', 'tc', 'bs', 'l', 'a'].some((id) => isOpenContainer(c, id))).toBe(false)
    expect(partAround(c, 'a')).toBe('a')
    expect(partAround(c, 'c0')).toBe('cs')
    expect(partAround(c, 'tp')).toBe('t')
    expect(partAround(c, 'i2')).toBe('l')
    expect(partAround(c, 'bt')).toBe('bs')
    expect(partAround(c, 'd')).toBe('d')
    expect(partAround(c, 'dp')).toBe('dp')
    expect(partAround(c, 'nope')).toBeNull()
  })

  it('Enter on the empty last part of a group or a fold-out leaves it; a column is not left', () => {
    for (const box of [group('g', p('a', 'In'), p('e', '')), { id: 'g', type: 'core/details', attrs: { summary: rich('T') }, children: [p('a', 'In'), p('e', '')] }]) {
      let t = tree(box)
      const change = splitBlock(ctx(t, caret('e', 'content', 0)), 'e', 'content', rich(''), rich(''))
      t = apply(t, change)
      expect(texts(t, null)).toEqual(['g', ''])
      expect(texts(t, 'g')).toEqual(['In'])
      expect(change!.selection).toEqual(caret('e', 'content', 0))
    }
    // The only part goes out too, and an empty one takes its place.
    let t = tree(group('g', p('e', '')))
    t = apply(t, splitBlock(ctx(t), 'e', 'content', rich(''), rich('')))
    expect(texts(t, null)).toEqual(['g', ''])
    expect(texts(t, 'g')).toEqual([''])
    t = tree(cols('1-1', [p('a', 'One'), p('e', '')], [p('b', 'Two')]))
    t = apply(t, splitBlock(ctx(t), 'e', 'content', rich(''), rich('')))
    expect(texts(t, null)).toEqual(['cs'])
    expect(texts(t, 'c0')).toEqual(['One', '', ''])
  })

  it('moving steps out of a group, through the columns and out of them, and never into another container', () => {
    let t = tree(p('x', 'Top'), cols('1-1', [p('a', 'A')], [group('g', p('m', 'M'))]), group('h', p('y', 'Y')))
    const up = (id: string): Change | null => moveBlocks(ctx(t), [id], -1, NO_SELECTION)
    const down = (id: string): Change | null => moveBlocks(ctx(t), [id], 1, NO_SELECTION)
    let change = up('m')
    expect(change!.announce).toBe('Moved out of: Group')
    t = apply(t, change)
    expect(texts(t, 'c1')).toEqual(['M', 'g'])
    expect(texts(t, 'g')).toEqual([''])
    change = up('m')
    expect(change!.announce).toBe('Moved into: Column')
    t = apply(t, change)
    expect(texts(t, 'c0')).toEqual(['A', 'M'])
    t = apply(t, up('m'))
    expect(texts(t, 'c0')).toEqual(['M', 'A'])
    change = up('m')
    expect(change!.announce).toBe('Moved out of: Columns')
    t = apply(t, change)
    expect(texts(t, null)).toEqual(['Top', 'M', 'cs', 'h'])
    // Down past the columns and the group, never into them; at the end of the document nothing.
    t = apply(t, down('m'))
    t = apply(t, down('m'))
    expect(texts(t, null)).toEqual(['Top', 'cs', 'h', 'M'])
    expect(down('m')).toBeNull()
    // Down from the first column into the start of the next, past the group there, and out after the columns.
    t = apply(t, down('a'))
    expect(texts(t, 'c1')).toEqual(['A', 'g'])
    t = apply(t, down('a'))
    t = apply(t, down('a'))
    expect(texts(t, null)).toEqual(['Top', 'cs', 'A', 'h', 'M'])
  })

  it('a part going into a column with only an empty text takes its place', () => {
    let t = tree(cols('1-1', [p('a', 'A')], [p('e', '')]))
    t = apply(t, moveBlocks(ctx(t), ['a'], 1, NO_SELECTION))
    expect(texts(t, 'c0')).toEqual([''])
    expect(texts(t, 'c1')).toEqual(['A'])
  })

  it('moving to any place takes an empty column\'s text, and names the container it enters or leaves', () => {
    let t = tree(p('x', 'Top'), cols('1-1', [p('a', 'A')], [p('e', '')]), group('g', p('y', 'Y')))
    let change = moveBlocksTo(ctx(t), ['x'], 'c1', null, NO_SELECTION)
    expect(change!.announce).toBe('Moved into: Column')
    t = apply(t, change)
    expect(texts(t, 'c1')).toEqual(['Top'])
    change = moveBlocksTo(ctx(t), ['x'], null, 'g', NO_SELECTION)
    expect(change!.announce).toBe('Moved out of: Columns')
    t = apply(t, change)
    expect(texts(t, 'c1')).toEqual([''])
    // Within one container: the position, as before.
    expect(moveBlocksTo(ctx(t), ['g'], null, 'x', NO_SELECTION)!.announce).toBe('Moved to position 2 of 3')
    expect(moveBlocksTo(ctx(t), ['y'], null, null, NO_SELECTION)!.announce).toBe('Moved out of: Group')
  })

  it('list items, table cells, buttons and columns move as before', () => {
    const t = tree(group('g', list('l', 'i1', 'i2')), { id: 'bs', type: 'core/buttons', attrs: {}, children: [{ id: 'bt', type: 'core/button', attrs: {} }] }, cols('1-1', [p('a', 'A')], [p('b', 'B')]))
    expect(moveBlocks(ctx(t), ['i1'], -1, NO_SELECTION)).toBeNull()
    expect(moveBlocks(ctx(t), ['bt'], 1, NO_SELECTION)).toBeNull()
    expect(moveBlocks(ctx(t), ['c0'], -1, NO_SELECTION)).toBeNull()
    expect(moveBlocks(ctx(t), ['c0'], 1, NO_SELECTION)!.announce).toBe('Moved to position 2 of 2')
    // The list as a whole leaves the group.
    expect(moveBlocks(ctx(t), ['l'], -1, NO_SELECTION)!.announce).toBe('Moved out of: Group')
  })

  it('Add column: an empty one at the end, the equal ratio, four at most', () => {
    let t = tree(cols('2-1', [p('a', 'A')], [p('b', 'B')]))
    const change = addColumn(ctx(t), 'cs')
    expect(change!.announce).toBe('Column added')
    t = apply(t, change)
    expect(t.nodes.get('cs')!.attrs.ratio).toBe('1-1-1')
    expect(texts(t, t.children.get('cs')![2]!)).toEqual([''])
    t = apply(t, addColumn(ctx(t), 'cs'))
    expect(t.nodes.get('cs')!.attrs.ratio).toBe('1-1-1-1')
    expect(addColumn(ctx(t), 'cs')).toBeNull()
    expect(addColumn(ctx(t), 'a')).toBeNull()
  })

  it('Take apart: the parts of every column in reading order, empty texts dropped unless nothing else is left', () => {
    let t = tree(p('x', 'Before'), cols('1-1-1', [p('a', 'A'), p('e1', '')], [p('e2', '')], [p('b', 'B')]))
    const change = takeColumnsApart(ctx(t), 'cs')
    expect(change!.announce).toBe('Columns taken apart')
    t = apply(t, change)
    expect(texts(t, null)).toEqual(['Before', 'A', 'B'])
    expect(change!.selection).toEqual(caret('a', 'content', 0))
    t = tree(cols('1-1', [p('e1', '')], [p('e2', '')]))
    t = apply(t, takeColumnsApart(ctx(t), 'cs'))
    expect(blocksFromTree(t).map((b) => b.id)).toEqual(['e1'])
  })

  it('Turn into Group makes a panel, and no wrap goes around one part of the type it makes', () => {
    const wrapGroup = groupTransforms[0]!, wrapColumns = columnsTransforms[0]!
    let t = tree(p('a', 'A'))
    t = apply(t, wrapGroup.run(ctx(t), ['a']))
    const g = t.children.get(null)![0]!
    expect(t.nodes.get(g)!.attrs.look).toBe('panel')
    expect(wrapGroup.run(ctx(t), [g])).toBeNull()
    t = tree(cols('1-1', [p('a', 'A')], [p('b', 'B')]), p('c', 'C'))
    expect(wrapColumns.run(ctx(t), ['cs'])).toBeNull()
    expect(wrapColumns.run(ctx(t), ['cs', 'c'])).not.toBeNull()
    expect(wrapGroup.run(ctx(t), ['cs'])).not.toBeNull()
  })

  it('any sequence of moves in nested containers loses nothing, keeps the schema and undoes exactly', () => {
    const build = (seed: readonly number[]): Block[] => {
      let k = 0, n = 0
      const next = (m: number): number => (seed[k++ % seed.length] ?? 0) % m
      const id = (): string => `b${String(++n)}`
      const part = (depth: number): Block => {
        const kind = depth > 2 ? next(2) : next(6)
        const kids = (max: number): Block[] => Array.from({ length: 1 + next(max) }, () => part(depth + 1))
        if (kind === 0) return p(id(), `t${String(n + 1)}`)
        if (kind === 1) { const l = id(); return list(l, ...Array.from({ length: 1 + next(2) }, () => id())) }
        if (kind === 2) return group(id(), ...kids(3))
        if (kind === 3) return { id: id(), type: 'core/details', attrs: { summary: rich('S') }, children: kids(2) }
        if (kind === 4) {
          const cs = id()
          const count = 2 + next(2)
          return { id: cs, type: 'core/columns', attrs: { ratio: count === 2 ? '1-1' : '1-1-1' }, children: Array.from({ length: count }, () => ({ id: id(), type: 'core/column', attrs: {}, children: kids(2) })) }
        }
        return { id: id(), type: 'core/buttons', attrs: {}, children: [{ id: id(), type: 'core/button', attrs: { text: rich('Go') } }] }
      }
      return Array.from({ length: 1 + next(4) }, () => part(0))
    }
    const kept = (t: Tree): string[] => [...t.nodes.values()]
      .filter((x) => !(x.type === 'core/paragraph' && fieldValue(x, 'content').text === '')).map((x) => x.id).sort()
    fc.assert(fc.property(fc.array(fc.nat(), { minLength: 1, maxLength: 60 }), fc.array(fc.tuple(fc.nat(), fc.boolean()), { maxLength: 16 }), (seed, moves) => {
      let t = tree(...build(seed))
      const before = kept(t)
      for (const [i, upward] of moves) {
        const all = [...t.nodes.keys()]
        const change = moveBlocks(ctx(t), [all[i % all.length]!], upward ? -1 : 1, NO_SELECTION)
        if (!change) continue
        const after = applyOperations(t, change.ops)
        const { issues } = validateDoc(serializeDoc({ version: DOC_VERSION, blocks: blocksFromTree(after.tree) }, coreRegistry), coreRegistry)
        expect(issues).toEqual([])
        expect(blocksFromTree(applyOperations(after.tree, after.inverse).tree)).toEqual(blocksFromTree(t))
        t = after.tree
        expect(kept(t)).toEqual(before)
      }
    }), { numRuns: 300 })
  })
})
