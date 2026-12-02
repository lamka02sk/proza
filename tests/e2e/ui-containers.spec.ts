/**
 * Working inside columns, groups and fold-outs (decision 0021): Enter
 * leaves a group or a fold-out, moving steps out of containers and through
 * columns, a click on a container's own box reaches the text inside, and
 * Turn into Group makes a panel.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { announcements, caret, expectCanonical, focusedBlock, open, outline, para, selection } from './editor-helpers'

type Raw = Record<string, unknown>
const group = (id: string, children: Raw[], look = ''): Raw => ({ id, type: 'core/group', attrs: { look }, children })
const columns = (...cols: Raw[][]): Raw => ({
  id: 'cs', type: 'core/columns', attrs: { ratio: '1-1' },
  children: cols.map((children, i) => ({ id: `col${String(i)}`, type: 'core/column', attrs: {}, children })),
})
const html = (page: Page): Promise<string> => page.evaluate(() => window.__editor!.editor.getHTML())
const options = (page: Page) => page.getByRole('dialog', { name: /^Options for this part/ })
// The stems: inside a container they are the whole tool set (decision 0021).
const openOptions = (page: Page) => page.locator('.gut:not(.is-hover) .legs').click()
const MOVE_UP = process.platform === 'darwin' ? 'Control+Shift+ArrowUp' : 'Alt+Shift+ArrowUp'
const MOVE_DOWN = process.platform === 'darwin' ? 'Control+Shift+ArrowDown' : 'Alt+Shift+ArrowDown'

test('Enter on an empty last line leaves a group and a fold-out, not a column', async ({ page }) => {
  await open(page, [
    group('g', [para('In the group', 'gp')]),
    { id: 'd', type: 'core/details', attrs: { summary: { text: 'Title', formats: [] } }, children: [para('In the fold-out', 'dp')] },
    columns([para('Left', 'l')], [para('Right', 'r')]),
  ])
  await caret(page, 'gp', 12)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('After the group')
  await caret(page, 'dp', 15)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('After the fold-out')
  await caret(page, 'l', 4)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expect(await outline(page)).toEqual([
    'group', '  paragraph: In the group', 'paragraph: After the group',
    'details: Title', '  paragraph: In the fold-out', 'paragraph: After the fold-out',
    'columns', '  column', '    paragraph: Left', '    paragraph: ', '    paragraph: ', '  column', '    paragraph: Right',
  ])
  await expectCanonical(page)
})

test('the move keys step out of a group, through the columns and out of them, announcing each container', async ({ page }) => {
  await open(page, [para('Top', 'top'), columns([para('Left', 'l')], [group('g', [para('Moving', 'm')])])])
  await caret(page, 'm', 0)
  await page.keyboard.press(MOVE_UP)
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved out of: Group')
  await page.keyboard.press(MOVE_UP)
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved into: Column')
  await page.keyboard.press(MOVE_UP)
  await page.keyboard.press(MOVE_UP)
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved out of: Columns')
  expect(await outline(page)).toEqual([
    'paragraph: Top', 'paragraph: Moving',
    'columns', '  column', '    paragraph: Left', '  column', '    group', '      paragraph: ',
  ])
  // The caret stayed in the moved text.
  expect(await selection(page)).toMatchObject({ kind: 'text', blockId: 'm' })
  await page.keyboard.press(MOVE_DOWN)
  await page.keyboard.press(MOVE_DOWN)
  expect(await outline(page)).toEqual([
    'paragraph: Top',
    'columns', '  column', '    paragraph: Left', '  column', '    group', '      paragraph: ', 'paragraph: Moving',
  ])
  await expectCanonical(page)
})

test('the options\' Move buttons are on exactly when the part can move', async ({ page }) => {
  await open(page, [para('First', 'a'), group('g', [para('Inside', 'gp')])])
  await caret(page, 'a', 0)
  await openOptions(page)
  await expect(options(page).getByRole('button', { name: 'Move up' })).toBeDisabled()
  await expect(options(page).getByRole('button', { name: 'Move down' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await caret(page, 'gp', 0)
  await openOptions(page)
  // Alone in the group, it can still leave it either way.
  await expect(options(page).getByRole('button', { name: 'Move up' })).toBeEnabled()
  await options(page).getByRole('button', { name: 'Move down' }).click()
  expect(await outline(page)).toEqual(['paragraph: First', 'group', '  paragraph: ', 'paragraph: Inside'])
  await page.keyboard.press('Escape')
  // At the end of the document it goes no further down; up it passes the group without entering it.
  await caret(page, 'gp', 0)
  await openOptions(page)
  await expect(options(page).getByRole('button', { name: 'Move down' })).toBeDisabled()
  await options(page).getByRole('button', { name: 'Move up' }).click()
  expect(await outline(page)).toEqual(['paragraph: First', 'paragraph: Inside', 'group', '  paragraph: '])
})

test('a click under a short column\'s text or on a group\'s padding places the caret inside; the gap between columns selects them', async ({ page }) => {
  await open(page, [
    columns([para('Short', 'l')], [para('One', 'r1'), para('Two', 'r2'), para('Three', 'r3'), para('Four', 'r4')]),
    group('g', [para('Panel text', 'gp')], 'panel'),
  ])
  const col = (await page.locator('[data-block="col0"]').boundingBox())!
  const text = (await page.locator('[data-block="l"]').boundingBox())!
  expect(col.y + col.height - (text.y + text.height)).toBeGreaterThan(20)
  await page.mouse.click(col.x + col.width / 2, col.y + col.height - 6)
  expect(await selection(page)).toEqual({ kind: 'text', blockId: 'l', field: 'content', anchor: 5, focus: 5 })
  const box = (await page.locator('[data-block="g"]').boundingBox())!
  const inner = (await page.locator('[data-block="gp"]').boundingBox())!
  expect(inner.y - box.y).toBeGreaterThan(4)
  await page.mouse.click(box.x + box.width / 2, box.y + 3)
  expect(await selection(page)).toEqual({ kind: 'text', blockId: 'gp', field: 'content', anchor: 0, focus: 0 })
  await page.keyboard.type('A ')
  expect(await html(page)).toContain('<p>A Panel text</p>')
  const right = (await page.locator('[data-block="col1"]').boundingBox())!
  const gap = col.x + col.width + (right.x - col.x - col.width) / 2
  expect(right.x - col.x - col.width).toBeGreaterThan(4)
  await page.mouse.click(gap, col.y + 6)
  expect(await selection(page)).toEqual({ kind: 'blocks', anchorId: 'cs', focusId: 'cs' })
})

test('Turn into Group makes a panel, and is not offered on a group', async ({ page }) => {
  await open(page, [para('Note', 'a')])
  await caret(page, 'a', 0)
  await openOptions(page)
  await options(page).getByRole('group', { name: 'Turn into' }).getByRole('button', { name: 'Group' }).click()
  expect(await html(page)).toBe('<div class="pz-group pz-look-panel"><p>Note</p></div>')
  await openOptions(page)
  await options(page).getByRole('group', { name: 'Options for' }).getByRole('button', { name: 'Group' }).click()
  await expect(options(page).getByRole('group', { name: 'Turn into' }).getByRole('button', { name: 'Group' })).toHaveCount(0)
})

// --- The tools follow the part (decision 0021, point 1) ---------------------

const current = (page: Page) => page.locator('.gut:not(.is-hover)')
/** The playground's two-column page: the field takes the whole width, so four columns sit side by side. */
const wide = (page: Page) => page.addStyleTag({ content: 'main.pg.grid { display: block !important; max-width: none !important; inline-size: 1240px; }' })
const tracks = (page: Page): Promise<number> => page.evaluate(() => getComputedStyle(document.querySelector('#editor')!.shadowRoot!.querySelector('.pz-columns')!).gridTemplateColumns.split(' ').length)

test('with the caret in a column the tools and the wash belong to the text there, and the plus adds inside the column', async ({ page }) => {
  await open(page, [columns([para('Left', 'l')], [para('Right', 'r')]), para('After', 'e')])
  await caret(page, 'l', 2)
  await expect(current(page).locator('[data-pz-legs="l"]')).toHaveAccessibleName('Options for this part. Drag to move it.')
  // Inside a container the stems alone: the settings button would sit over the neighbouring column.
  await expect(current(page).locator('.cfg')).toHaveCount(0)
  await expect(page.locator('.pz-block.is-part')).toHaveAttribute('data-block', 'l')
  await current(page).locator('[data-pz-plus="l"]').click()
  const menu = page.getByRole('dialog', { name: 'Add to your text' })
  await expect(menu.getByText('Adds it below “Text: Left”.')).toBeVisible()
  await menu.getByRole('combobox', { name: 'Search what to add' }).fill('head')
  await page.keyboard.press('Enter')
  expect(await outline(page)).toEqual(['columns', '  column', '    paragraph: Left', '    heading2: ', '  column', '    paragraph: Right', 'paragraph: After'])
  // Top-level parts keep the settings button.
  await caret(page, 'e', 0)
  await expect(current(page).locator('.cfg')).toHaveCount(1)
  await expect(page.locator('.pz-block.is-part')).toHaveAttribute('data-block', 'e')
  await expectCanonical(page)
})

test('the last part of a column has a plus; the last part of the document does not', async ({ page }) => {
  await open(page, [columns([para('Left', 'l')], [para('Right', 'r')]), para('End', 'e')])
  await caret(page, 'r', 0)
  await expect(current(page).locator('[data-pz-plus="r"]')).toBeVisible()
  await caret(page, 'e', 0)
  await expect(current(page).locator('.cfg')).toBeVisible()
  await expect(current(page).locator('.plus')).toHaveCount(0)
  // A container that is the last part: the parts inside it still have their plus, and Add something is below.
  await open(page, [para('First', 'f'), group('g', [para('In the group', 'gp')], 'panel')])
  await caret(page, 'gp', 0)
  await expect(current(page).locator('[data-pz-plus="gp"]')).toBeVisible()
})

test('the tools under the pointer follow a part in the second column, and stay while the pointer moves onto them', async ({ page }) => {
  await open(page, [para('Top', 'top'), columns([para('Left', 'l')], [para('One', 'r1'), para('Two', 'r2')])])
  await caret(page, 'top', 0)
  const two = (await page.locator('[data-block="r2"]').boundingBox())!
  await page.mouse.move(two.x + two.width / 2, two.y + two.height / 2)
  const hover = page.locator('.gut.is-hover')
  await expect(hover.locator('[data-pz-legs="r2"]')).toHaveCount(1)
  await expect(page.locator('[data-block="r2"]')).toHaveAttribute('data-hover', '')
  // Across the column's padding onto the stems, then down to the plus: the set stays.
  const legs = (await hover.locator('.legs').boundingBox())!
  await page.mouse.move(two.x + 4, two.y + two.height / 2, { steps: 3 })
  await page.mouse.move(legs.x + legs.width / 2, legs.y + legs.height / 2, { steps: 3 })
  await expect(hover.locator('[data-pz-legs="r2"]')).toHaveCount(1)
  const plus = (await hover.locator('.plus').boundingBox())!
  await page.mouse.move(plus.x + plus.width / 2, plus.y + plus.height / 2, { steps: 5 })
  await expect(hover.locator('[data-pz-plus="r2"]')).toHaveCount(1)
  // Over the first column's text, that text.
  const one = (await page.locator('[data-block="l"]').boundingBox())!
  await page.mouse.move(one.x + one.width / 2, one.y + one.height / 2)
  await expect(hover.locator('[data-pz-legs="l"]')).toHaveCount(1)
  await expect(page.locator('[data-block="r2"]')).not.toHaveAttribute('data-hover', '')
})

test('the options open on the nested part with the path from the outermost block, and stay on it after Move', async ({ page }) => {
  await open(page, [para('Top', 'top'), columns([para('Left', 'l')], [group('g', [para('Moving', 'm')])])])
  await caret(page, 'm', 0)
  await openOptions(page)
  const path = options(page).getByRole('group', { name: 'Options for' })
  await expect(path.getByRole('button')).toHaveText(['Columns', 'Column', 'Group', 'Text'])
  await expect(path.getByRole('button', { name: 'Text' })).toHaveAttribute('aria-pressed', 'true')
  await expect(options(page)).toHaveAccessibleName('Options for this part: Text: Moving')
  await options(page).getByRole('button', { name: 'Move up' }).click()
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved out of: Group')
  // Still the part that moved, now one level up.
  await expect(path.getByRole('button')).toHaveText(['Columns', 'Column', 'Text'])
  await expect(options(page)).toHaveAccessibleName('Options for this part: Text: Moving')
  await options(page).getByRole('button', { name: 'Move up' }).click()
  await options(page).getByRole('button', { name: 'Move up' }).click()
  await options(page).getByRole('button', { name: 'Move up' }).click()
  expect(await outline(page)).toEqual(['paragraph: Top', 'paragraph: Moving', 'columns', '  column', '    paragraph: Left', '  column', '    group', '      paragraph: '])
  await expect(options(page)).toHaveAccessibleName('Options for this part: Text: Moving')
  await expect(options(page).getByRole('group', { name: 'Options for' })).toHaveCount(0)
})

for (const [n, query] of [[2, ''], [4, ''], [2, '?dir=rtl']] as const) {
  test(`the tools beside a part in ${String(n)} columns${query ? ' (right to left)' : ''} never cover the neighbouring column's text`, async ({ page }) => {
    await open(page, undefined, query)
    await wide(page)
    const cols = Array.from({ length: n }, (_, i) => [para(`Column ${String(i + 1)} has a line that is long enough to wrap.`, `t${String(i)}`), para('Second', `s${String(i)}`)])
    await page.evaluate((b) => { window.__editor!.editor.setContent({ version: 1, blocks: b }) }, [{ ...columns(...cols), attrs: { ratio: n === 4 ? '1-1-1-1' : '1-1' } }])
    await expect.poll(() => tracks(page)).toBe(n)
    for (let i = 1; i < n; i++) {
      for (const id of [`t${String(i)}`, `s${String(i)}`]) {
        await caret(page, id, 0)
        await expect(current(page).locator(`[data-pz-legs="${id}"]`)).toBeVisible()
        const tools = [
          (await current(page).boundingBox())!,
          (await current(page).locator('.plus').boundingBox())!,
          (await page.locator('.stems').boundingBox())!,
        ]
        // The neighbours' text, on both sides.
        for (const j of [i - 1, i + 1].filter((j) => j >= 0 && j < n)) {
          for (const field of await page.locator(`[data-block="col${String(j)}"] [data-field]`).all()) {
            const text = (await field.boundingBox())!
            for (const box of tools) {
              const apart = box.x + box.width <= text.x || text.x + text.width <= box.x || box.y + box.height <= text.y || text.y + text.height <= box.y
              expect(apart, `${id} tools over column ${String(j)}`).toBe(true)
            }
          }
        }
      }
    }
  })
}

test('Alt+F10 reaches the tools of a part in a column; Enter on the stems opens its options', async ({ page }) => {
  await open(page, [columns([para('Left', 'l')], [para('Right', 'r')])])
  await caret(page, 'r', 2)
  // The Columns bar comes first (decision 0021, point 2); the part's tools are one Tab stop before it.
  await page.keyboard.press('Alt+F10')
  await expect(page.getByRole('toolbar', { name: 'Tools: Columns' }).getByRole('button', { name: 'Columns', exact: true })).toBeFocused()
  const legs = current(page).locator('[data-pz-legs="r"]')
  // Firefox stops once on the bar's own element first (Reka's toolbar takes Shift+Tab out of itself a step late).
  for (let i = 0; i < 2 && !(await legs.evaluate((el) => el.getRootNode() instanceof ShadowRoot && (el.getRootNode() as ShadowRoot).activeElement === el)); i++) await page.keyboard.press('Shift+Tab')
  await expect(legs).toBeFocused()
  await expect(current(page)).toHaveAttribute('role', 'toolbar')
  await page.keyboard.press('Enter')
  await expect(options(page)).toHaveAccessibleName('Options for this part: Text: Right')
  await page.keyboard.press('Escape')
  await expect(options(page)).toBeHidden()
  await expect(legs).toBeFocused()
})

test('the stems run along two selected parts inside a group', async ({ page }) => {
  await open(page, [para('Top', 'top'), group('g', [para('One', 'g1'), para('Two', 'g2'), para('Three', 'g3')], 'panel')])
  await caret(page, 'g1', 0)
  await page.evaluate(() => { window.__editor!.editor.select({ kind: 'blocks', anchorId: 'g1', focusId: 'g2' }) })
  const stems = page.locator('.stems')
  await expect(stems).toHaveCount(1)
  const one = (await page.locator('[data-block="g1"]').boundingBox())!
  const two = (await page.locator('[data-block="g2"]').boundingBox())!
  await expect.poll(async () => {
    const s = (await stems.boundingBox())!
    return [Math.round(s.y - one.y), Math.round(s.y + s.height - (two.y + two.height))]
  }).toEqual([0, 0])
})

// ---------------------------------------------------------------------------
// The bar on the container (decision 0021, point 2), columns keep their parts (point 3), at rest (point 7)

const bar = (page: Page, name: string) => page.getByRole('toolbar', { name: `Tools: ${name}` })
const apart = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
const table = (id: string): Raw => ({
  id, type: 'core/table', attrs: {}, children: [{ id: `${id}r`, type: 'core/table-row', attrs: {}, children: [
    { id: `${id}a`, type: 'core/table-cell', attrs: {}, children: [para('Cell', `${id}ap`)] },
    { id: `${id}b`, type: 'core/table-cell', attrs: {}, children: [para('Cell', `${id}bp`)] },
  ] }],
})

test('the Columns bar shows with the caret in a column and changes the ratio in one click', async ({ page }) => {
  await open(page, [para('Above', 'top'), columns([para('Left', 'l')], [para('Right', 'r')])])
  await expect(bar(page, 'Columns')).toHaveCount(0)
  await caret(page, 'r', 1)
  const b = bar(page, 'Columns')
  await expect(b).toBeVisible()
  await expect(b.getByRole('button', { name: 'Two equal' })).toHaveAttribute('aria-pressed', 'true')
  await expect(b.getByRole('button', { name: 'Three equal' })).toHaveAttribute('title', 'Three equal')
  await b.getByRole('button', { name: 'Three equal' }).click()
  expect(await outline(page)).toEqual(['paragraph: Above', 'columns', '  column', '    paragraph: Left', '  column', '    paragraph: Right', '  column', '    paragraph: '])
  await expect(b.getByRole('button', { name: 'Three equal' })).toHaveAttribute('aria-pressed', 'true')
  await expect(b.getByRole('button', { name: 'Two equal' })).toHaveAttribute('aria-pressed', 'false')
  await expectCanonical(page)
})

test('Add column adds up to four, then is off with its reason', async ({ page }) => {
  await open(page, [columns([para('Left', 'l')], [para('Right', 'r')])])
  await caret(page, 'l', 0)
  const add = bar(page, 'Columns').getByRole('button', { name: 'Add column' })
  await add.click()
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Column added')
  // The caret is in the new column.
  expect(await selection(page)).toMatchObject({ kind: 'text', field: 'content', anchor: 0 })
  await add.click()
  await expect(add).toHaveAttribute('aria-disabled', 'true')
  await expect(add).toHaveAccessibleDescription('Four columns is the most')
  // Still focusable, so its reason is read out; a click does nothing.
  await add.click({ force: true })
  expect((await outline(page)).filter((l) => l === '  column')).toHaveLength(4)
  expect(await html(page)).toContain('pz-layout-1-1-1-1')
})

test('Take apart puts every part of the columns in their place, in reading order, and says so', async ({ page }) => {
  await open(page, [para('Above', 'top'), columns([para('One', 'a'), para('', 'e')], [para('Two', 'b'), para('Three', 'c')]), para('Below', 'end')])
  await caret(page, 'b', 0)
  await bar(page, 'Columns').getByRole('button', { name: 'Take the columns apart' }).click()
  expect(await outline(page)).toEqual(['paragraph: Above', 'paragraph: One', 'paragraph: Two', 'paragraph: Three', 'paragraph: Below'])
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Columns taken apart')
  await expect(bar(page, 'Columns')).toHaveCount(0)
  await expectCanonical(page)
})

test('the Group bar changes the look and takes the group apart', async ({ page }) => {
  await open(page, [para('Above', 'top'), group('g', [para('In the group', 'gp')])])
  await caret(page, 'gp', 2)
  const b = bar(page, 'Group')
  await expect(b.getByRole('button', { name: 'Plain' })).toHaveAttribute('aria-pressed', 'true')
  await b.getByRole('button', { name: 'Panel' }).click()
  await expect(b.getByRole('button', { name: 'Panel' })).toHaveAttribute('aria-pressed', 'true')
  expect(await html(page)).toContain('<div class="pz-group pz-look-panel"><p>In the group</p></div>')
  await b.getByRole('button', { name: 'Take the group apart' }).click()
  expect(await outline(page)).toEqual(['paragraph: Above', 'paragraph: In the group'])
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Group taken apart')
})

test('the bar\'s name selects the container whole; Delete then removes it', async ({ page }) => {
  await open(page, [para('Above', 'top'), columns([para('Left', 'l')], [para('Right', 'r')]), para('Below', 'end')])
  await caret(page, 'l', 0)
  const name = bar(page, 'Columns').getByRole('button', { name: 'Columns', exact: true })
  await expect(name).toHaveAccessibleDescription('Selects the whole part, to move, remove or change it')
  await name.click()
  expect(await selection(page)).toEqual({ kind: 'blocks', anchorId: 'cs', focusId: 'cs' })
  // The stems and the options are the Columns' now.
  await expect(page.locator('.gut:not(.is-hover) [data-pz-cfg="cs"]')).toBeVisible()
  await page.keyboard.press('Delete')
  expect(await outline(page)).toEqual(['paragraph: Above', 'paragraph: Below'])
})

test('Alt+F10 reaches the container bar first; arrows move along it and Escape goes back to the caret', async ({ page }) => {
  await open(page, [para('Above', 'top'), group('g', [para('In the group', 'gp')], 'panel')])
  await caret(page, 'gp', 3)
  await page.keyboard.press('Alt+F10')
  const b = bar(page, 'Group')
  await expect(b.getByRole('button', { name: 'Group', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(b.getByRole('button', { name: 'Plain' })).toBeFocused()
  await page.keyboard.press('Escape')
  expect(await focusedBlock(page)).toBe('gp')
  expect(await selection(page)).toMatchObject({ kind: 'text', blockId: 'gp', anchor: 3 })
})

test('the nearest block with tools wins: a group or a table in a column shows its own bar', async ({ page }) => {
  await open(page, [columns([group('g', [para('Grouped', 'gp')])], [table('t')])])
  await caret(page, 'gp', 0)
  await expect(bar(page, 'Group')).toBeVisible()
  await expect(bar(page, 'Columns')).toHaveCount(0)
  await caret(page, 'tap', 0)
  await expect(page.getByRole('toolbar', { name: 'This row and column' })).toBeVisible()
  await expect(bar(page, 'Columns')).toHaveCount(0)
  await expect(bar(page, 'Group')).toHaveCount(0)
})

test('the bar covers neither the text you are in nor the stems, and the part above stays clickable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, [para('A line above the columns that runs long enough to sit under the bar', 'top'), columns([para('Left', 'l')], [para('Right', 'r')])])
  await caret(page, 'l', 2)
  const b = bar(page, 'Columns')
  await expect(b).toBeVisible()
  const box = (await b.boundingBox())!
  for (const el of [page.locator('[data-block="l"] [data-field]'), page.locator('[data-block="r"] [data-field]'), page.locator('.stems')]) {
    expect(apart(box, (await el.boundingBox())!)).toBe(true)
  }
  // Typing does not move it.
  await page.keyboard.type(' more words and more words and more words to wrap the line in the column')
  await expect.poll(async () => (await b.boundingBox())!.y).toBe(box.y)
  // Over the part above the bar steps aside, and a click there places the caret in it.
  const top = (await page.locator('[data-block="top"]').boundingBox())!
  await page.mouse.move(top.x + top.width - 10, top.y + top.height / 2)
  await page.mouse.move(box.x + 20, top.y + top.height / 2, { steps: 4 })
  await expect(b).toHaveClass(/is-away/)
  await page.mouse.click(box.x + 20, top.y + top.height / 2)
  expect(await selection(page)).toMatchObject({ kind: 'text', blockId: 'top' })
})

test('Columns that are the first part get the bar under them, clear of their text', async ({ page }) => {
  await open(page, [columns([para('Left', 'l')], [para('Right', 'r')]), para('Below', 'end')])
  await caret(page, 'r', 0)
  const b = bar(page, 'Columns')
  await expect(b).toHaveClass(/is-below/)
  const box = (await b.boundingBox())!
  const cols = (await page.locator('[data-block="cs"]').boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(cols.y + cols.height)
})

test('the options of Columns hold Add column and Take apart, and name each ratio drawing', async ({ page }) => {
  await open(page, [columns([para('Left', 'l')], [para('Right', 'r')])])
  await caret(page, 'l', 0)
  await openOptions(page)
  await options(page).getByRole('group', { name: 'Options for' }).getByRole('button', { name: 'Columns' }).click()
  await expect(options(page).getByRole('group', { name: 'Columns' }).getByRole('button', { name: 'Wide, then narrow' })).toHaveAttribute('title', 'Wide, then narrow')
  await options(page).getByRole('button', { name: 'Add column' }).click()
  expect((await outline(page)).filter((l) => l === '  column')).toHaveLength(3)
  await caret(page, 'l', 0)
  await openOptions(page)
  await options(page).getByRole('group', { name: 'Options for' }).getByRole('button', { name: 'Columns' }).click()
  await options(page).getByRole('button', { name: 'Take the columns apart' }).click()
  expect(await outline(page)).toEqual(['paragraph: Left', 'paragraph: Right'])
})

for (const query of ['', '?dir=rtl']) {
  test(`a column's Move buttons are named for where it goes${query ? ' (right to left)' : ''}`, async ({ page }) => {
    await open(page, [columns([para('Left', 'l')], [para('Right', 'r')])], query)
    await page.evaluate(() => { window.__editor!.editor.select({ kind: 'blocks', anchorId: 'col0', focusId: 'col0' }) })
    await openOptions(page)
    const [back, on] = query ? ['Move right', 'Move left'] : ['Move left', 'Move right']
    await expect(options(page).locator('.pair .btn')).toHaveText([back, on])
    await expect(options(page).getByRole('button', { name: back })).toBeDisabled()
    await options(page).getByRole('button', { name: on }).click()
    expect(await outline(page)).toEqual(['columns', '  column', '    paragraph: Right', '  column', '    paragraph: Left'])
    // The list view names them the same way.
    await page.keyboard.press('Escape')
    await page.getByRole('toolbar', { name: 'Editor tools' }).getByRole('button', { name: 'Outline' }).click()
    await page.getByRole('treeitem', { name: 'Column', exact: true }).first().focus()
    await expect(page.locator('.tree-actions .btn').first()).toHaveText(back)
    await expect(page.locator('.tree-actions .btn').nth(1)).toHaveText(on)
  })
}

test('an empty column shows a dashed frame at rest; text in a plain group lines up with the text around it', async ({ page }) => {
  await open(page, [para('Top', 'top'), columns([para('Words', 'l')], [para('', 'e')]), group('g', [para('Grouped', 'gp')]), para('End', 'end')])
  await caret(page, 'end', 0)
  await expect(page.locator('[data-block="col1"]')).toHaveCSS('outline-style', 'dashed')
  await expect(page.locator('[data-block="col0"]')).not.toHaveCSS('outline-style', 'dashed')
  // Canvas only.
  expect(await html(page)).not.toContain('is-empty')
  const x = async (id: string): Promise<number> => page.locator(`[data-block="${id}"] [data-field]`).evaluate((el) => {
    const r = document.createRange()
    r.selectNodeContents(el)
    return Math.round(r.getClientRects()[0]!.left)
  })
  expect(await x('gp')).toBe(await x('top'))
  // A click in the empty column puts the caret there.
  await page.locator('[data-block="col1"]').click()
  expect(await selection(page)).toMatchObject({ kind: 'text', blockId: 'e' })
})

test('the layout sample passes axe with a container bar showing, light and dark', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const theme of ['light', 'dark']) {
    await open(page, undefined, `?sample=layout&theme=${theme}`)
    for (const [field, name] of [['cp2', 'Columns'], ['gp', 'Group']] as const) {
      await page.locator(`[data-block="${field}"] [data-field]`).click()
      await expect(bar(page, name)).toBeVisible()
      const results = await new AxeBuilder({ page }).include('#editor').analyze()
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    }
  }
})

// --- Dragging into and out of containers (decision 0021, point 6) ---------------------------

type Point = { x: number; y: number }
const box = async (page: Page, id: string) => (await page.locator(`[data-block="${id}"]`).boundingBox())!
/** Take the part with the caret (or the part selected whole) by its stems and start dragging. */
async function grab(page: Page): Promise<void> {
  const h = (await page.locator('.gut:not(.is-hover) .legs').boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + 12, { steps: 3 })
}
const hover = (page: Page, p: Point) => page.mouse.move(p.x, p.y, { steps: 8 })
const dropline = (page: Page) => page.locator('.dropline')
/** Two boxes share their inline extent, to the pixel. */
const across = (a: { x: number; width: number }, b: { x: number; width: number }): void => {
  expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(1)
}
/** The drop line spans the block `id`, once it has eased there. */
const lineAcross = (page: Page, id: string) => expect.poll(async () => {
  const a = await dropline(page).boundingBox(), b = await box(page, id)
  return a !== null && Math.abs(a.x - b.x) <= 1 && Math.abs(a.width - b.width) <= 1
}).toBe(true)

for (const query of ['', '?dir=rtl']) {
  test(`a top-level text dragged between two parts of the second column lands there, the line spanning that column${query ? ' (right to left)' : ''}`, async ({ page }) => {
    await open(page, undefined, query)
    await page.evaluate((b) => { window.__editor!.editor.setContent({ version: 1, blocks: b }) },
      [para('Moving', 'm'), columns([para('Left', 'l')], [para('One', 'r1'), para('Two', 'r2')]), para('End', 'z')])
    const was = await outline(page)
    await caret(page, 'm', 2)
    await grab(page)
    const r1 = await box(page, 'r1')
    await hover(page, { x: r1.x + r1.width / 2, y: r1.y + r1.height + 3 })
    await expect(dropline(page)).toBeVisible()
    await lineAcross(page, 'col1')
    // The part follows the pointer sideways too, lifted.
    await expect(page.locator('[data-block="m"][data-drag]')).toHaveCSS('box-shadow', /rgba/)
    await page.mouse.up()
    expect(await outline(page)).toEqual(['columns', '  column', '    paragraph: Left', '  column', '    paragraph: One', '    paragraph: Moving', '    paragraph: Two', 'paragraph: End'])
    await expect(dropline(page)).toBeHidden()
    await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved into: Column')
    // The caret stayed in the moved text and the tools followed it; the drag was not a click.
    expect(await selection(page)).toMatchObject({ kind: 'text', blockId: 'm', anchor: 2 })
    await expect(page.locator('.gut:not(.is-hover) [data-pz-legs="m"]')).toBeVisible()
    await expect(options(page)).toBeHidden()
    // One Undo puts everything back.
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+z`)
    expect(await outline(page)).toEqual(was)
    await expectCanonical(page)
  })
}

test('a part dropped on an empty column takes the place of its empty text', async ({ page }) => {
  await open(page, [para('Moving', 'm'), columns([para('Left', 'l')], [para('', 'e')])])
  await caret(page, 'm', 0)
  await grab(page)
  const e = await box(page, 'e')
  await hover(page, { x: e.x + e.width / 2, y: e.y + e.height / 2 })
  // The column shows itself as the target: framed whole, no line.
  await expect(page.locator('.droparea')).toBeVisible()
  await expect(dropline(page)).toBeHidden()
  // The column glides up as the part is carried away; the frame is where it lands. Slow engines (WebKit in CI) are still gliding.
  await expect.poll(async () => Math.abs((await page.locator('.droparea').boundingBox())!.y - (await box(page, 'col1')).y)).toBeLessThanOrEqual(1)
  across((await page.locator('.droparea').boundingBox())!, await box(page, 'col1'))
  await page.mouse.up()
  expect(await outline(page)).toEqual(['columns', '  column', '    paragraph: Left', '  column', '    paragraph: Moving'])
  await expectCanonical(page)
})

test('a part moves from one column to another, and out of the columns past their edge', async ({ page }) => {
  await open(page, [columns([para('A', 'a'), para('B', 'b')], [para('C', 'c')]), para('End', 'z')])
  await caret(page, 'a', 0)
  await grab(page)
  const c = await box(page, 'c')
  await hover(page, { x: c.x + c.width / 2, y: c.y + c.height - 3 })
  await lineAcross(page, 'col1')
  await page.mouse.up()
  expect(await outline(page)).toEqual(['columns', '  column', '    paragraph: B', '  column', '    paragraph: C', '    paragraph: A', 'paragraph: End'])
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved into: Column')
  // Near the bottom edge of the Columns, still over the column, the gap after them.
  await caret(page, 'b', 0)
  await grab(page)
  const cs = await box(page, 'cs'), col0 = await box(page, 'col0')
  await hover(page, { x: col0.x + col0.width / 2, y: cs.y + cs.height - 4 })
  await expect.poll(async () => (await dropline(page).boundingBox())!.width).toBeGreaterThan(cs.width - 30)
  expect((await dropline(page).boundingBox())!.y).toBeGreaterThan(cs.y + cs.height - 4)
  await page.mouse.up()
  expect(await outline(page)).toEqual(['columns', '  column', '    paragraph: ', '  column', '    paragraph: C', '    paragraph: A', 'paragraph: B', 'paragraph: End'])
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved out of: Columns')
  await expectCanonical(page)
})

test('a part leaves a group to go before it, and enters a fold-out', async ({ page }) => {
  await open(page, [
    para('Top', 't'), group('g', [para('One', 'g1'), para('Two', 'g2')], 'panel'),
    { id: 'd', type: 'core/details', attrs: { summary: { text: 'Title', formats: [] } }, children: [para('Inside', 'dp')] },
  ])
  await caret(page, 'g2', 0)
  await grab(page)
  const g = await box(page, 'g'), g1 = await box(page, 'g1')
  await hover(page, { x: g1.x + g1.width / 2, y: g.y + 3 })
  await page.mouse.up()
  expect((await outline(page)).slice(0, 4)).toEqual(['paragraph: Top', 'paragraph: Two', 'group', '  paragraph: One'])
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved out of: Group')
  await caret(page, 't', 0)
  await grab(page)
  const dp = await box(page, 'dp')
  await hover(page, { x: dp.x + dp.width / 2, y: dp.y + dp.height - 3 })
  await page.mouse.up()
  expect(await outline(page)).toEqual(['paragraph: Two', 'group', '  paragraph: One', 'details: Title', '  paragraph: Inside', '  paragraph: Top'])
  await expect.poll(async () => (await announcements(page)).at(-1)).toBe('Moved into: Fold-out')
  await expectCanonical(page)
})

test('a group is never dropped into itself, and Escape puts a dragged part back', async ({ page }) => {
  await open(page, [para('Top', 't'), group('g', [para('Inner', 'gi'), para('More', 'gm')], 'panel'), para('After', 'z')])
  const was = await outline(page)
  await page.evaluate(() => { window.__editor!.editor.select({ kind: 'blocks', anchorId: 'g', focusId: 'g' }) })
  await grab(page)
  const gi = await box(page, 'gi')
  await hover(page, { x: gi.x + gi.width / 2, y: gi.y + gi.height - 2 })
  // No line inside the group: only the document's gaps around it.
  await expect(dropline(page)).toBeVisible()
  expect((await dropline(page).boundingBox())!.width).toBeGreaterThan(gi.width)
  await page.mouse.up()
  expect(await outline(page)).toEqual(was)
  // Escape mid-drag: no line, nothing moved, the options stay closed.
  await caret(page, 't', 0)
  await grab(page)
  await hover(page, { x: gi.x + gi.width / 2, y: gi.y + gi.height - 2 })
  await expect(dropline(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dropline(page)).toBeHidden()
  await expect(page.locator('[data-drag]')).toHaveCount(0)
  await page.mouse.up()
  expect(await outline(page)).toEqual(was)
  await expect(options(page)).toBeHidden()
})
