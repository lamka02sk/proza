/**
 * Legacy HTML (decision 0020): stored HTML of an older editor, read with a
 * legacy policy, comes back as HTML that loses nothing a page shows, in every
 * engine, and reading that output again changes nothing.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { caret, open } from './editor-helpers'

const fixture = readFileSync(join(import.meta.dirname, '../fixtures/legacy/tinymce-page.html'), 'utf8')

async function harness(page: Page): Promise<void> {
  await page.goto('/harness/import/')
  await page.waitForFunction(() => window.__import !== undefined)
}

interface LegacyResult { html: string; losses: { kind: string; detail: string; count: number }[]; stable: boolean; again: string }

const LISTED = { frames: ['maps.example.org', { host: 'forms.example.org', sandbox: false as const }] }

function run(page: Page, input: string, policy: object = LISTED): Promise<LegacyResult> {
  return page.evaluate(([i, p]) => window.__import!.run(i, { source: 'tinymce', legacy: p }) as unknown as LegacyResult, [input, policy] as const)
}

test('a TinyMCE page loses nothing and reads back the same', async ({ page }) => {
  await harness(page)
  const r = await run(page, fixture)
  expect(r.losses, r.html).toEqual([])
  expect(r.stable, `${r.html}\n---\n${r.again}`).toBe(true)
  expect(r.again).toBe(r.html)
})

/** One construction of legacy HTML each, with what the output must contain. */
const CASES: readonly (readonly [string, string, readonly string[]])[] = [
  ['text colour', '<p><span style="color: #a3001b;">Red</span></p>', ['<span style="color: #a3001b">Red</span>']],
  ['background of text', '<p><span style="background-color: #fff1cc;">Marked</span></p>', ['<span style="background-color: #fff1cc">Marked</span>']],
  ['font size', '<p><span style="font-size: 14pt;">Big</span></p>', ['<span style="font-size: 14pt">Big</span>']],
  ['font family', '<p><span style="font-family: georgia, serif;">Serif</span></p>', ['<span style="font-family: georgia, serif">Serif</span>']],
  ['a font element', '<p><font color="#004370" face="Arial" size="2">Old</font></p>', ['<span style="color: #004370; font-family: Arial; font-size: small">Old</span>']],
  ['a box with a class and a style', '<div class="box" style="border: 1px solid red;"><p>Inside</p></div>', ['<div class="box" style="border: 1px solid red"><p>Inside</p></div>']],
  ['a section with a class', '<section class="card"><p>Card</p></section>', ['<section class="card"><p>Card</p></section>']],
  ['text directly in a box', '<div class="slot" style="padding: 10px;">[WIDGET=1]</div>', ['<div class="slot" style="padding: 10px">[WIDGET=1]</div>']],
  ['alignment as a style', '<p style="text-align: right;">Right</p><h2 style="text-align: left;">Left</h2>', ['<p style="text-align: right">Right</p>', '<h2 style="text-align: left">Left</h2>']],
  ['justified text', '<p align="justify">Even</p>', ['<p style="text-align: justify">Even</p>']],
  ['a frame of a listed site', '<iframe src="https://maps.example.org/embed?q=1" width="100%" height="450" title="Map"></iframe>', ['<iframe src="https://maps.example.org/embed?q=1" title="Map" width="100%" height="450" sandbox="']],
  ['a frame without a sandbox', '<iframe src="https://forms.example.org/f/1" width="640" height="800" frameborder="0"></iframe>', ['<iframe src="https://forms.example.org/f/1" width="640" height="800" frameborder="0"></iframe>']],
  ['a named anchor', '<p><a name="top"></a>Start</p>', ['<p><a name="top"></a>Start</p>']],
  ['an icon', '<p><i class="icon icon-file"></i> File</p>', ['<p><i class="icon icon-file"></i> File</p>']],
  ['a link with a title and classes', '<p><a href="/a" class="btn md:px-5" title="Go">Go</a></p>', ['<a class="btn md:px-5" href="/a" title="Go">Go</a>']],
  ['a picture with its own style', '<figure class="image"><img src="/a.jpg" alt="A" style="float: left;"></figure>', ['<figure class="image"><img src="/a.jpg" alt="A"', 'style="float: left"']],
  // Proza's own output for a picture part the text flows around: the float is the part's again.
  ['a picture part the text flows around', '<figure style="float: left; max-width: 50%; margin: 0 1.25em .5em 0"><img src="/a.jpg" alt="A"></figure>',
    ['<figure style="float: left; max-width: 50%; margin: 0 1.25em .5em 0"><img src="/a.jpg" alt="A"']],
  ['a picture inside text', '<p>Before <img src="/a.png" alt="A" style="vertical-align: middle;"> after</p>', ['<p>Before <img src="/a.png" alt="A" style="vertical-align: middle"> after</p>']],
  ['a table as written', '<table border="1" cellspacing="0"><colgroup><col width="120"></colgroup><tr><td valign="top">A</td></tr></table>', ['<table border="1" cellspacing="0"><colgroup><col style="width: 120px"></colgroup><tbody><tr><td style="vertical-align: top">A</td></tr></tbody></table>']],
  ['an empty line', '<p>&nbsp;</p>', ['<p> </p>']],
  ['a form as raw HTML', '<form action="/s"><input name="q" onfocus="x()"></form>', ['<form action="/s"><input name="q"></form>']],
  // Proza 0.1.4 (decision 0025).
  ['a frame\'s scrolling and loading', '<iframe src="https://maps.example.org/e" width="800" height="500" scrolling="no" loading="lazy"></iframe>', ['width="800" height="500" scrolling="no" loading="lazy" sandbox="']],
  ['a frame of a listed site at an http: or protocol-relative address', '<iframe src="//maps.example.org/e"></iframe><iframe src="http://maps.example.org/f"></iframe>', ['<iframe src="//maps.example.org/e" sandbox="', '<iframe src="http://maps.example.org/f" sandbox="']],
  ['a list item\'s own number', '<ol start="3"><li value="5">a</li><li>b</li></ol>', ['<ol start="3"><li value="5">a</li><li>b</li></ol>']],
  ['a link with a name', '<p><a href="#dole" name="hore">x</a></p>', ['<p><a href="#dole" id="hore">x</a></p>']],
  ['a link with an id', '<p><a id="hore" href="https://x.sk">x</a></p>', ['<p><a href="https://x.sk" id="hore">x</a></p>']],
  ['a box with an id read as a paragraph', '<div id="obsah">text</div>', ['<p id="obsah">text</p>']],
  ['an article', '<article class="a"><p>x</p></article>', ['<article class="a"><p>x</p></article>']],
  ['a section named for screen readers', '<section class="perex" aria-label="Perex"><p>x</p></section>', ['<section class="perex" aria-label="Perex"><p>x</p></section>']],
  ['a table and a frame named for screen readers', '<table aria-label="Ceny"><tr><td>A</td></tr></table><iframe src="https://maps.example.org/e" aria-label="Mapa"></iframe>', ['<table aria-label="Ceny">', '<iframe src="https://maps.example.org/e" sandbox="', 'aria-label="Mapa"']],
  ['a link named for screen readers', '<p><a href="https://x.sk" aria-label="Popis">x</a></p>', ['<p><a href="https://x.sk" aria-label="Popis">x</a></p>']],
  ['a link to a named window', '<p><a href="https://x.sk" target="_new" rel="noopener">x</a></p>', ['<p><a href="https://x.sk" target="_blank" rel="noopener">x</a></p>']],
  ['a link\'s rel', '<p><a href="https://x.sk" target="_blank" rel="nofollow">x</a> <a href="/a" rel="nofollow" target="_self">y</a></p>', ['<a href="https://x.sk" target="_blank" rel="nofollow noopener">x</a> <a href="/a" rel="nofollow">y</a>']],
]

test.describe('each construction survives', () => {
  for (const [name, input, wanted] of CASES) {
    test(name, async ({ page }) => {
      await harness(page)
      const r = await run(page, input)
      for (const w of wanted) expect(r.html).toContain(w)
      expect(r.html).not.toMatch(/class="[^"]*\bpz-/)
      expect(r.losses, r.html).toEqual([])
      expect(r.again).toBe(r.html)
    })
  }
})

test('with every site listed, any frame stays a frame as written, without a sandbox when the host says so', async ({ page }) => {
  await harness(page)
  const any = { frames: [{ host: '*', sandbox: false }] }
  for (const src of ['https://drive.google.com/file/x', '//www.youtube.com/embed/x', 'http://www.youtube.com/embed/x']) {
    const r = await run(page, `<iframe src="${src}" width="640" height="480"></iframe>`, any)
    expect(r.html).toBe(`<iframe src="${src}" width="640" height="480"></iframe>`)
    expect(r.again).toBe(r.html)
  }
  // Without the entry an unlisted site is still a link.
  expect((await run(page, '<iframe src="https://drive.google.com/file/x"></iframe>')).html).toBe('<p class="pz-embed-link"><a href="https://drive.google.com/file/x">https://drive.google.com/file/x</a></p>')
})

test('an article or any other element never breaks the output', async ({ page }) => {
  await harness(page)
  for (const tag of ['article', 'header', 'footer', 'main', 'nav', 'aside', 'address', 'hgroup', 'search', 'x-widget']) {
    const r = await run(page, `<${tag} class="a" aria-label="L"><p>x</p></${tag}>`)
    expect(r.html, tag).toContain('>x<')
    expect(r.again, tag).toBe(r.html)
  }
})

test('a float Proza wrote reads back as the picture part\'s float, so its option shows it', async ({ page }) => {
  await harness(page)
  const r = await run(page, '<figure style="float: right; max-width: 50%; margin: 0 0 .5em 1.25em"><img src="/a.jpg" alt="A"></figure>') as LegacyResult & { blocks: { attrs: Record<string, unknown> }[] }
  expect(r.blocks[0]!.attrs).toMatchObject({ float: 'end' })
  expect(r.blocks[0]!.attrs.htmlStyle).toBeUndefined()
})

test('without the policy nothing changes', async ({ page }) => {
  await harness(page)
  const r = await page.evaluate((i) => window.__import!.run(i, { source: 'tinymce' }), '<p style="text-align: center;"><span style="color: #1D4ED8;">Blue</span></p>')
  expect(r.html).toBe('<p class="pz-text-center pz-color-blue">Blue</p>')
})

test('a no-break space alone in a table cell is kept, in a paragraph or not, and reads back the same', async ({ page }) => {
  await harness(page)
  // Found by the property below (seed -323372229): the bare space was taken for layout and dropped on the second read.
  for (const input of ['<table><td><p>&nbsp;</p></td></table>', '<table><td>&nbsp;</td></table>']) {
    const r = await run(page, input)
    expect(r.html, input).toContain('<td>\u00a0</td>')
    expect(r.again, input).toBe(r.html)
  }
})

test('a quote of only a footer is its text and reads back the same', async ({ page }) => {
  await harness(page)
  // Found by the property below (seed -955473735, Firefox): the footer became a citation of an empty quote.
  const r = await run(page, '<blockquote><footer>a</footer></blockquote>')
  expect(r.html).toBe('<blockquote><p>a</p></blockquote>')
  expect(r.again).toBe(r.html)
})

test('legacy import of any HTML is valid and reads back the same', async ({ page }) => {
  await harness(page)
  const failures = await page.evaluate(() => window.__import!.legacyProperties(400))
  expect(failures).toEqual([])
})

test.describe('in the editor', () => {
  const LEGACY = '<p style="text-align: center;"><span style="color: #a3001b;">Red</span> text</p><div class="note" style="border: 1px solid #ccc;"><p>In a box</p></div><p><a name="top"></a>End</p><iframe src="https://maps.example.org/embed" width="600" height="400" title="Map"></iframe>'

  test('loads legacy HTML, shows its look, keeps it through typing, and writes it back', async ({ page }) => {
    await page.goto('/editor/?legacy')
    await page.waitForFunction(() => window.__editor !== undefined)
    await page.evaluate((h) => { window.__editor!.editor.setContent(h) }, LEGACY)
    // The look shows in the canvas, set through the CSSOM.
    await expect(page.locator('#editor [data-field] span[data-pz-style]')).toHaveCSS('color', 'rgb(163, 0, 27)')
    await expect(page.locator('#editor .pz-block.note')).toHaveCSS('border-top-style', 'solid')
    await expect(page.locator('#editor [data-pz-object="anchor"]')).toHaveCount(1)
    await expect(page.locator('#editor .pz-frame-part')).toContainText('maps.example.org')
    // Typing at the end of the coloured word extends its span, as a format does.
    const first = await page.evaluate(() => window.__editor!.json().blocks[0]!.id)
    await caret(page, first, 3)
    await page.keyboard.type('dish')
    expect(await page.evaluate(() => window.__editor!.editor.getHTML())).toBe([
      '<p style="text-align: center"><span style="color: #a3001b">Reddish</span> text</p>',
      '<div class="note" style="border: 1px solid #ccc"><p>In a box</p></div>',
      '<p><a name="top"></a>End</p>',
      '<iframe src="https://maps.example.org/embed" title="Map" width="600" height="400" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"></iframe>',
    ].join('\n'))
  })

  test('pasted HTML is still converted to clean parts', async ({ page }) => {
    await page.goto('/editor/?legacy')
    await page.waitForFunction(() => window.__editor !== undefined)
    const result = await page.evaluate(() => window.__editor!.editor.importHtml('<p style="text-align: center;"><span style="color: #a3001b;">Red</span></p>').blocks)
    expect(result[0]!.attrs).toMatchObject({ textAlign: 'center', htmlStyle: '' })
  })

  test('a frame part names the sites it may show and refuses others', async ({ page }) => {
    await page.goto('/editor/?legacy')
    await page.waitForFunction(() => window.__editor !== undefined)
    await page.evaluate(() => { window.__editor!.editor.setContent({ version: 1, blocks: [{ id: 'f', type: 'core/frame', attrs: { src: '' } }] }) })
    await page.locator('#editor [data-block="f"]').click()
    await expect(page.locator('#editor .pz-frame-part .hint')).toContainText('maps.example.org')
    const address = page.locator('#editor .pz-frame-part input').first()
    await address.fill('https://elsewhere.example/page')
    await address.press('Tab')
    await expect(page.locator('#editor .pz-frame-part .hint')).toHaveText('This address cannot be embedded here. It is published as a link.')
    await expect(address).toHaveAttribute('aria-invalid', 'true')
    expect(await page.evaluate(() => window.__editor!.editor.getHTML())).toBe('<p><a href="https://elsewhere.example/page">https://elsewhere.example/page</a></p>')
  })

  test('a frame part names no sites when every site may be embedded, and turns its scrollbar off in its options', async ({ page }) => {
    await open(page, [{ id: 'f', type: 'core/frame', attrs: { src: '//www.youtube.com/embed/x', width: '800', height: '500' } }], '?legacy=any')
    await page.locator('#editor [data-block="f"]').click()
    await expect(page.locator('#editor .pz-frame-part .hint')).toHaveText('A page from any site can be embedded.')
    await expect(page.locator('#editor .pz-frame-host')).toHaveText('www.youtube.com')
    await page.locator('.gut:not(.is-hover) .cfg').click()
    const dlg = page.getByRole('dialog', { name: /^Options for this part/ })
    await dlg.getByLabel('No scrollbar').check()
    await dlg.getByRole('button', { name: 'More' }).click()
    const label = dlg.getByLabel('Label for screen readers')
    await expect(label).toHaveAccessibleDescription(/name of this part/)
    await label.fill('Video')
    await label.press('Enter')
    expect(await page.evaluate(() => window.__editor!.editor.getHTML())).toBe('<iframe src="//www.youtube.com/embed/x" width="800" height="500" scrolling="no" aria-label="Video"></iframe>')
  })

  test('the link field keeps a link\'s other attributes and edits its label for screen readers', async ({ page }) => {
    const link = { href: 'https://x.sk', target: '_blank', rel: 'nofollow', id: 'hore', class: 'btn', 'aria-label': 'Popis' }
    await open(page, [{ id: 'a', type: 'core/paragraph', attrs: { content: { text: 'see x', formats: [{ type: 'link', start: 4, end: 5, attrs: link }] } } }], '?legacy')
    await caret(page, 'a', 4, 5)
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+k`)
    const label = page.getByRole('textbox', { name: 'Label for screen readers' })
    await expect(label).toHaveValue('Popis')
    await label.fill('Nový popis')
    await label.press('Enter')
    expect(await page.evaluate(() => window.__editor!.editor.getHTML())).toBe('<p>see <a class="btn" href="https://x.sk" target="_blank" id="hore" rel="nofollow noopener" aria-label="Nový popis">x</a></p>')
  })
})
