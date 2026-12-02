/**
 * The format bar: the bubble over selected
 * words, the link field, more formats, Alt+F10, the docked option.
 */
import { expect, test } from '@playwright/test'
import { MOD, caret, code, expectCanonical, item, list, open, para, quote } from './editor-helpers'

const bubble = (page: import('@playwright/test').Page) => page.getByRole('toolbar', { name: 'Format the selected words' })
/** The bar at a bare caret: a pointer convenience, out of the Tab order and the accessibility tree (no toolbar role). */
const caretBar = (page: import('@playwright/test').Page) => page.locator('#editor .fmt-bubble')
const json = (page: import('@playwright/test').Page) => page.evaluate(() => window.__editor!.json().blocks.map((b) => b.attrs.content))

test('the bubble shows above the part with the caret, or above the selected words; typing hides it until the pointer moves', async ({ page }) => {
  await open(page, [para('one two three', 'a')])
  await caret(page, 'a', 2)
  await expect(caretBar(page)).toBeVisible()
  await expect(caretBar(page).locator('[aria-label="Bold"]')).toHaveAttribute('aria-hidden', 'true')
  const text = (await page.locator('[data-block="a"] [data-field]').boundingBox())!
  expect((await caretBar(page).boundingBox())!.y + (await caretBar(page).boundingBox())!.height).toBeLessThanOrEqual(text.y + 2)
  await page.keyboard.type('x')
  await expect(caretBar(page)).toBeHidden()
  await page.mouse.move(text.x + 20, text.y + text.height / 2)
  await page.mouse.move(text.x + 40, text.y + text.height / 2)
  await expect(caretBar(page)).toBeVisible()
  await caret(page, 'a', 5, 8)
  await expect(bubble(page)).toBeVisible()
  expect((await bubble(page).boundingBox())!.y + (await bubble(page).boundingBox())!.height).toBeLessThanOrEqual(text.y + 2)
})

test('the bar at a bare caret sits above the whole part, whichever of its fields has the caret', async ({ page }) => {
  const cell = (id: string, text: string) => ({ id, type: 'core/table-cell', attrs: {}, children: [para(text, `${id}p`)] })
  const row = (id: string, cells: ReturnType<typeof cell>[]) => ({ id, type: 'core/table-row', attrs: {}, children: cells })
  await open(page, [
    list([item('one', 'i1'), item('two', 'i2'), item('three', 'i3')], 'bullet', 'l'),
    quote([para('quoted words', 'qp')], 'Someone', 'q'),
    { id: 't', type: 'core/table', attrs: { caption: { text: 'Prices', formats: [] } }, children: [row('r0', [cell('c00', 'a'), cell('c01', 'b')]), row('r1', [cell('c10', 'c'), cell('c11', 'd')])] },
  ])
  for (const [block, part, field] of [['i3', 'l', 'content'], ['q', 'q', 'citation'], ['c11p', 't', 'content']] as const) {
    await caret(page, block, 1, 1, field)
    await expect(caretBar(page)).toBeVisible()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const top = (await page.locator(`[data-block="${part}"]`).boundingBox())!.y
    const bar = (await caretBar(page).boundingBox())!
    expect(bar.y + bar.height, `${block} ${field}`).toBeLessThanOrEqual(top + 2)
  }
})

test('with nothing selected the bar acts on the whole part and the caret stays; a link under the caret is edited as it is', async ({ page }) => {
  await open(page, [para('one two', 'a'), { id: 'b', type: 'core/paragraph', attrs: { content: { text: 'see docs', formats: [{ type: 'link', start: 4, end: 8, attrs: { href: 'https://a.example' } }] } } }])
  await caret(page, 'a', 2)
  const bold = caretBar(page).locator('[aria-label="Bold"]')
  await bold.click()
  expect((await json(page))[0]).toEqual({ text: 'one two', formats: [{ type: 'bold', start: 0, end: 7 }] })
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => window.__editor!.editor.selection)).toMatchObject({ kind: 'text', blockId: 'a', anchor: 2, focus: 2 })
  await caret(page, 'b', 6)
  await caretBar(page).locator('button', { hasText: 'Link' }).click()
  const input = page.getByRole('combobox', { name: 'Web address the words should lead to' })
  await expect(input).toHaveValue('https://a.example')
  await input.fill('https://b.example')
  await page.keyboard.press('Enter')
  expect((await json(page))[1]).toEqual({ text: 'see docs', formats: [{ type: 'link', start: 4, end: 8, attrs: { href: 'https://b.example' } }] })
})

test('bold from the bubble formats the words and shows as pressed; the caret stays in the text', async ({ page }) => {
  await open(page, [para('one two three', 'a')])
  await caret(page, 'a', 4, 7)
  const bold = bubble(page).getByRole('button', { name: 'Bold' })
  await expect(bold).toHaveAttribute('aria-pressed', 'false')
  await bold.click()
  expect(await json(page)).toEqual([{ text: 'one two three', formats: [{ type: 'bold', start: 4, end: 7 }] }])
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-block="a"] [data-field]')).toBeFocused()
  await expectCanonical(page)
})

test('Mod+K opens the link field; Enter links the words; a bad address is refused with a message', async ({ page }) => {
  await open(page, [para('see the docs', 'a')])
  await caret(page, 'a', 8, 12)
  await page.keyboard.press(`${MOD}+k`)
  const input = page.getByRole('combobox', { name: 'Web address the words should lead to' })
  await expect(input).toBeFocused()
  await input.fill('javascript:alert(1)')
  await input.press('Enter')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert')).toHaveText(/Use a web address/)
  await input.fill('https://example.com/docs')
  await input.press('Enter')
  expect(await json(page)).toEqual([{ text: 'see the docs', formats: [{ type: 'link', start: 8, end: 12, attrs: { href: 'https://example.com/docs' } }] }])
  await expect(page.locator('[data-block="a"] [data-field]')).toBeFocused()
})

test('the link field edits and removes an existing link; Escape cancels', async ({ page }) => {
  await open(page, [{ id: 'a', type: 'core/paragraph', attrs: { content: { text: 'see docs', formats: [{ type: 'link', start: 4, end: 8, attrs: { href: 'https://a.example' } }] } } }])
  await caret(page, 'a', 4, 8)
  await bubble(page).getByRole('button', { name: 'Link' }).click()
  const input = page.getByRole('combobox', { name: 'Web address the words should lead to' })
  await expect(input).toHaveValue('https://a.example')
  await page.keyboard.press('Escape')
  await expect(input).toBeHidden()
  await expect(page.locator('[data-block="a"] [data-field]')).toBeFocused()
  await caret(page, 'a', 4, 8)
  await bubble(page).getByRole('button', { name: 'Link' }).click()
  await page.getByRole('button', { name: 'Remove link' }).click()
  expect(await json(page)).toEqual([{ text: 'see docs', formats: [] }])
})

test('more formats from the menu, and clear formatting', async ({ page }) => {
  await open(page, [para('one two', 'a')])
  await caret(page, 'a', 0, 3)
  await bubble(page).getByRole('button', { name: 'More formatting' }).click()
  await page.getByRole('menuitem', { name: 'Underline' }).click()
  expect(await json(page)).toEqual([{ text: 'one two', formats: [{ type: 'underline', start: 0, end: 3 }] }])
  await caret(page, 'a', 0, 3)
  await bubble(page).getByRole('button', { name: 'More formatting' }).click()
  await page.getByRole('menuitem', { name: 'Clear formatting' }).click()
  expect(await json(page)).toEqual([{ text: 'one two', formats: [] }])
})

test('B and I on the bubble are plain letters, not tiles of Special characters', async ({ page }) => {
  await open(page, [para('one two', 'a')])
  await caret(page, 'a', 0, 3)
  const shadow = await bubble(page).getByRole('button', { name: 'Bold' }).locator('span').evaluate((el) => getComputedStyle(el).boxShadow)
  expect(shadow).toBe('none')
})

test('colour: a colour of the palette, back to the default colour, and highlight', async ({ page }) => {
  await open(page, [para('one two three', 'a')], '?preset=full')
  await caret(page, 'a', 4, 7)
  await bubble(page).getByRole('button', { name: 'Colour' }).click()
  await page.getByRole('menuitemradio', { name: 'Blue' }).click()
  expect(await json(page)).toEqual([{ text: 'one two three', formats: [{ type: 'color', start: 4, end: 7, attrs: { color: 'blue' } }] }])
  await expect(page.locator('[data-block="a"] [data-field]')).toBeFocused()
  await caret(page, 'a', 4, 7)
  await bubble(page).getByRole('button', { name: 'Colour: Blue' }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Blue' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('menuitemradio', { name: 'Default colour' }).click()
  expect(await json(page)).toEqual([{ text: 'one two three', formats: [] }])
  await caret(page, 'a', 4, 7)
  await bubble(page).getByRole('button', { name: 'Colour' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Highlight' }).click()
  expect(await json(page)).toEqual([{ text: 'one two three', formats: [{ type: 'highlight', start: 4, end: 7 }] }])
  await expectCanonical(page)
})

test('colour: a long palette is a grid; arrows move by row and column, the name shows below, letters jump by name', async ({ page }) => {
  await open(page, [para('one two three', 'a')], '?preset=full&palette')
  await caret(page, 'a', 4, 7)
  await bubble(page).getByRole('button', { name: 'Colour' }).click()
  const grid = page.getByRole('group', { name: 'Colour' })
  await expect(grid.getByRole('menuitemradio')).toHaveCount(25)
  await page.keyboard.press('ArrowDown')
  await expect(grid.getByRole('menuitemradio', { name: 'Default colour' })).toBeFocused()
  // Eight to a row: Down from the default colour is the ninth swatch.
  await page.keyboard.press('ArrowDown')
  await expect(grid.getByRole('menuitemradio', { name: 'Green', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(grid.getByRole('menuitemradio', { name: 'Emerald' })).toBeFocused()
  await expect(page.locator('.pop-menu .sw-name')).toHaveText('Emerald')
  await page.keyboard.type('cob')
  await expect(grid.getByRole('menuitemradio', { name: 'Cobalt' })).toBeFocused()
  await page.keyboard.press('Enter')
  expect(await json(page)).toEqual([{ text: 'one two three', formats: [{ type: 'color', start: 4, end: 7, attrs: { color: 'cobalt' } }] }])
  await expect(page.locator('[data-block="a"] [data-field]')).toBeFocused()
})

test('abbreviation and language: a field in the bar, the language picked by its name; keyboard key from the menu', async ({ page }) => {
  await open(page, [para('HTML auf Deutsch', 'a')], '?preset=full')
  const more = async (item: string): Promise<void> => {
    await bubble(page).getByRole('button', { name: 'More formatting' }).click()
    await page.getByRole('menuitem', { name: item }).click()
  }
  await caret(page, 'a', 0, 4)
  await more('Abbreviation…')
  const full = page.getByRole('textbox', { name: 'Full form of the abbreviation' })
  await expect(full).toBeFocused()
  await page.keyboard.type('HyperText Markup Language')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-block="a"] [data-field]')).toBeFocused()
  await caret(page, 'a', 9, 16)
  await more('Language…')
  const language = page.getByRole('combobox', { name: 'Language of the selected words' })
  await page.keyboard.type('germ')
  await expect(page.getByRole('option', { name: /German/ })).toBeVisible()
  await page.keyboard.press('Enter')
  expect(await json(page)).toEqual([{ text: 'HTML auf Deutsch', formats: [
    { type: 'abbr', start: 0, end: 4, attrs: { title: 'HyperText Markup Language' } },
    { type: 'lang', start: 9, end: 16, attrs: { lang: 'de' } },
  ] }])
  // A code that is not a language is refused with a message; Escape leaves the words as they were.
  await caret(page, 'a', 5, 8)
  await more('Language…')
  await page.keyboard.type('not a language')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toHaveText('Choose a language from the list, or type its code, such as en or de-AT.')
  await expect(language).toHaveAttribute('aria-invalid', 'true')
  await page.keyboard.press('Escape')
  await expect(language).toBeHidden()
  await expect(page.locator('[data-block="a"] [data-field]')).toBeFocused()
  await caret(page, 'a', 5, 8)
  await more('Keyboard key')
  expect(await json(page)).toEqual([{ text: 'HTML auf Deutsch', formats: expect.arrayContaining([{ type: 'kbd', start: 5, end: 8 }]) }])
  await expectCanonical(page)
})

test('Alt+F10 goes to the bubble when words are selected, to the part tools otherwise; Escape comes back', async ({ page }) => {
  await open(page, [para('one two', 'a')])
  await caret(page, 'a', 0, 3)
  await page.keyboard.press('Alt+F10')
  await expect(bubble(page).getByRole('button', { name: 'Bold' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(bubble(page).getByRole('button', { name: 'Italic' })).toBeFocused()
  await page.keyboard.press('Enter')
  expect(await json(page)).toEqual([{ text: 'one two', formats: [{ type: 'italic', start: 0, end: 3 }] }])
  await caret(page, 'a', 1)
  await page.keyboard.press('Alt+F10')
  await expect(page.getByRole('toolbar', { name: 'Tools for this part' }).getByRole('button', { name: 'Settings for this part' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-block="a"] [data-field]')).toBeFocused()
})

test('a code block gets no bubble', async ({ page }) => {
  await open(page, [code('const x = 1', 'c')])
  await caret(page, 'c', 0, 5)
  await expect(bubble(page)).toBeHidden()
})

test('docked: the format bar sits at the top of the field; with nothing selected it acts on the whole part', async ({ page }) => {
  await open(page, [para('one', 'a')], '?toolbar=docked')
  await caret(page, 'a', 3)
  const bar = page.locator('.fmt-docked')
  await expect(bar).toBeVisible()
  const field = await page.locator('.ed').boundingBox()
  expect((await bar.boundingBox())!.y).toBeLessThan(field!.y + 12)
  await bar.getByRole('button', { name: 'Bold' }).click()
  await page.keyboard.type('X')
  expect(await json(page)).toEqual([{ text: 'oneX', formats: [{ type: 'bold', start: 0, end: 4 }] }])
})
