# Changelog

Proza follows [semantic versioning](https://semver.org). The public API is what [`docs/api/report.md`](docs/api/report.md) lists. Stored documents carry their own version and always load in later releases.

## 0.1.4 (2026-12-07)

### Legacy HTML (decision 0025)

- `frames` takes `*` for every site: `legacy: { frames: [{ host: '*', sandbox: false }] }` keeps any frame a frame, without a sandbox. A listed site's frame stays a frame at an `http:` or protocol-relative (`//`) address too, written as it was. Without a new entry nothing changes. The frame part's hint then says any site can be embedded instead of listing them.
- Frames keep `scrolling` and `loading`; the frame part's options have No scrollbar (`scrolling="no"`).
- A numbered list's item keeps its own number (`<li value="5">`).
- A link keeps its `id`, and its `name` becomes its `id`, so links to it still land. A `<div id>` read as a paragraph gives its id to the paragraph.
- `<article>` renders: a group with the `article` tag threw `Element <article> is not allowed` in `render()`, with or without a policy. With a class, a style or a name for screen readers it stays an `article`; without them it unwraps like `header`. Import and output of any HTML is checked not to throw.
- `aria-label` is kept on parts (sections, boxes, tables, frames) and links: every part has the common attribute `ariaLabel`, the legacy link format `aria-label`. In a legacy editor, part options (More) and the link field have Label for screen readers.
- A link's `target` other than `_self`, `_parent` and `_top` (ChatGPT's `_new`) becomes `_blank`; its `rel` is kept (without `opener`), with `noopener` added when it opens a new window.
- The link field keeps the rest of the link it edits: changing the address no longer drops a legacy link's title, classes, id or `rel`. `setLink()` takes `label` besides `newWindow` (`LinkOptions`).
- `htmlLosses` counts the equivalents: `name` and `id` of a link, a named window and `_blank`, each `rel` token, an id on whichever element has it.
- The initial bundle budget is 216 kB (measured 215.3 kB).
- New: `BlockEditing.labelled`, `UiStrings` `ariaLabel`, `ariaLabelHint`, `frameAnySite`, `frameNoScroll` and `frameNoScrollHint`, `LinkOptions`, `LegacyFrame.host` `*`.

## 0.1.3 (2026-12-02)

### Interface

- `a11y.inline` (`a11y-inline` on `<proza-editor>`, decision 0024): the checker's problems are marked in the text while writing. Their words are highlighted, a part whose problem has no words (a picture without a description) is outlined, and each part with problems has a red badge with their number on its top edge, towards its end, filled for an error and a ring for a warning, pulsing so it is not missed (reduced motion stills it); a click opens the check panel at that part's first problem. Off by default.
- The format bar at a bare caret steps aside while the pointer is over another part, as a container's bar does, so the part above stays clickable.
- A long tip or message in the status line wraps onto a second line instead of being cut off. The find bar and the status line share one sticky foot.
- The part tools sit closer to the text: the start gutter is 56px instead of 60px, and the stems 14px from the text instead of 20px.
- The format bar offers every format that applies to selected words: Colour (the palette's text colours and highlight), and in More, keyboard key, Abbreviation… and Language…, which open a field in the bar like Link. Language suggests languages by their names in the interface language and sets the direction for right-to-left ones. A host still decides what is offered through its preset's `formats`.
- `FormatTarget` has `setFormat()` and `removeFormat()`.
- Text around pictures (decision 0022): a picture part's options have Text around it (None, Left, Right). The picture takes at most half the column, the text and headings flow beside it, and in a narrow column it takes a line of its own. The `float` support and the inline picture's `float` attribute render as `pz-float-start` and `pz-float-end`, or as inline styles in legacy output. Imported floats become `float` instead of alignment.
- Pictures in text (decision 0023): a click on one (or Shift and an arrow over it) opens a panel by it: its description, the side the text runs beside it, link, replace, make it a picture part when it stands alone in its paragraph, remove. More formatting has Picture in text…: from the library, an upload or a web address, at the start of the part, floating at the end of the line, asking for its description. The check's Go to opens the panel at the description.
- The format bar shows whenever a text has the caret, at the top left of the part; with nothing selected its actions apply to the whole part, and the caret stays. Typing hides it until the pointer moves. Keyboard shortcuts still act at the caret.
- `.pz-content` lays out its parts in normal flow instead of a grid, so text can flow around a floated picture; wide and full parts keep their width. A host stylesheet that sets `grid-column` on its children no longer has an effect.
- Long palettes: the text colour menu shows more than eight colours as a grid of swatches, with the name of the one under the pointer or focus below it; arrows move by row and column, and typing a name jumps to it. In part options the colours are one tab stop, with arrows between them and the name beside the label.
- In WebKit, typing a letter in the Colour or More menu no longer replaces the selected words.
- Menus and popovers of the status line open over the format bar instead of under it.
- The format bar at a bare caret sits above the whole part, whichever of its fields has the caret: a list item, a quote's citation, a caption, a fold-out's title or a table cell. It was above that field.

### Working inside containers

- Enter on an empty last line leaves a group or a fold-out, as it leaves a quote. Columns are not left by Enter.
- Move up and Move down (keys, part options, list view) step out of a group, a fold-out or the columns at their edge, and from one column into the next; the announcement names the container. The Move buttons are off exactly when the part cannot move.
- A click below a short column's text or on a group's padding puts the caret in the text inside; the gap between columns still selects the columns.
- Turn into Group makes a panel, as the add menu's group does. A group is not offered around one group, nor columns around one set of columns.
- The tools follow the part at any depth: with the caret in a column, a group or a fold-out, the stems, the plus and the wash are beside the text there, and the plus adds inside its container. Inside a container the stems alone open the options (the settings button would cover the neighbouring column); Alt+F10 reaches them. The last part of a container has a plus; only the last part of the document does not.
- The tools and the faint wash under the pointer follow the part under it, in a column too. The stems run along selected parts inside any container.
- The part options open on the part; their path reads from the outermost block down to it, and they stay on a part that Move takes out of its container.
- `addColumn` and `takeColumnsApart` for the columns' tools; `Strings` gains `movedOut`, `movedInto`, `columnAdded` and `columnsApart`.
- A bar on columns and groups: a small inverted bar over the container's start corner while the selection is inside it (under it when the container is the first part), one Tab stop after the text and first for Alt+F10. Columns: the five ratios (the current one pressed), Add column (off at four, saying why), Take apart. Group: Plain, Panel, Outline, Take apart. Its name selects the container whole, so Delete, the stems and the options act on it. The nearest container wins: a group in a column shows the group's bar, a table in a column its cell bar. Over the part above, the bar steps aside so that part stays clickable, as the cell bar does over another cell.
- The Columns options have Add column and Take apart too, the path for assistive technology that does not use the bar.
- A column's Move buttons read Move left and Move right, swapped in right-to-left text, in the part options and the list view. `BlockEditing.sideBySide` marks a block whose siblings run along the line; `UiStrings` gains `moveLeft`, `moveRight` and, in `layout`, `tools`, `selectWhole`, `addColumn`, `addColumnLimit` and `columnsApart`.
- At rest a column that holds only an empty text shows a faint dashed frame in the canvas (never in output). While you are in the columns they show as faint fills instead of lines, which crossed the stems.
- Text in a plain group starts where the text around it starts, as on the page.
- Dragging a part by its stems works at any depth, into and out of columns, groups and fold-outs. What is under the pointer decides: the innermost container there that takes the part, then the nearest gap in it; the drop line spans that container (a column's width, or the text column outside). Within 10 px of the outer edge of the columns or a group, and in the gap between columns, the line is the one outside, before or after them. A column or group holding only an empty text is framed whole and the part takes the place of that text. A part is never dropped into itself; where nothing takes it no line shows and the release does nothing. Escape during the drag puts the part back.
- The carried part follows the pointer sideways too, kept inside the editor, so a part as wide as the text moves only up and down; the drop line draws above it, and the plus and settings button hide while it is carried. The drop is one Undo step, keeps the caret in the part (or selects it), and is announced with the container's name when it changes container. Moved parts inside containers glide to their new place as top-level parts do, sideways too.
- `moveBlocksTo` (the list view's Move to and dragging) takes an empty column's lone text away as the move keys do, and announces `movedInto` or `movedOut` when the container changes.

### Fixed

- B and I on the format bar showed as bordered tiles: the Special characters panel's class matched them.
- The device preview menu listed its choices on one line.
- Add and the starters stay under the text when the text column is narrower than the editor: in the device preview and the expanded editor.
- The stems and part tools stay beside the part after it moves (they stayed at its old place) and when the device preview switches on or off.

### Accessibility check

- A picture inside text without a description is an error (`alt-missing-inline`), so `a11y.onSave: 'block'` stops it. An empty `alt` counts as missing: a picture in text has no decorative choice, and imported `alt=""` is as often an editor's default as a decision.

## 0.1.2 (2026-11-23)

### Legacy HTML

- `legacy` option (`createEditor`, `importHtml`, `render`): a site that stores HTML other editors and its pages read keeps it as written. HTML content keeps inline styles (colours, sizes, fonts, backgrounds, alignment, boxes), the site's classes, boxes with them (`<div class="note">`, `<section>`), named anchors, icon elements, link titles and classes, empty lines, table borders and column widths, and frames of the sites the policy lists, each with its own sandbox. Output is plain HTML without Proza's classes where an inline style says the same. Pasted content is still converted to clean parts.
- With `rawHtml` on, what no part can hold (a form, an SVG) stays as raw HTML.
- The Embedded page part (`core/frame`) for those frames, with its address and title on the part, a preview on request and a checker rule for a missing title.
- `htmlLosses(before, after)`: what an HTML round trip lost, for checking stored records before switching.
- `sanitizeElement` and `sanitizerPolicy` take the same policy; `legacyFormats()`, `LEGACY_STYLES`, `FRAME_SANDBOX` and `cleanStyle` are exported.
- Without the option nothing changes. Stored JSON gains attributes only where legacy markup sets them.

### Fixes

- A named anchor (`<a name>`) inside text is no longer lost by its own link hole.
- A stray U+FFFC in imported text no longer leaves an empty paragraph or a trailing space.
- A language span around a block in the same language no longer repeats inside it.

## 0.1.1 (2026-11-22)

### Languages

- Czech, German, Spanish, French and Hungarian interfaces, beside English and Slovak: the editor, the published page's words (`renderLabels`), the checker's vague-link and new-window words, and the character picker's names.
- **Breaking:** only English is built in. Every other language is its own entry, `@lamka02sk/proza/locales/<lang>`, so a host bundles only what it imports. Replace `locale: 'sk'` with `import { sk } from '@lamka02sk/proza/locales/sk'` and `locale: sk`. For `<proza-editor locale="sk">`, list it: `defineEditorElement({ languages: [sk] })`. An unknown locale name now throws instead of falling back to English.
- `languages` option: the locales `locale` can name.

### Fixes

- The README logo shows on GitHub's dark theme.

## 0.1.0 (2026-11-22)

First public release.

### The package

- `@lamka02sk/proza`: `createEditor()`, the `Editor`, and what you need to write block types (`defineBlock`, `defineSchema`, `RichTextView`, `BlockList`, `useEditor`, `newBlock`, `h`).
- `@lamka02sk/proza/element`: the `<proza-editor>` form field.
- `@lamka02sk/proza/vue`: the `ProzaEditor` component with `v-model`.
- `@lamka02sk/proza/render`: rendering, validation and the sanitiser policy. Runs in Node without a DOM.
- `@lamka02sk/proza/content.css` for the published page and `@lamka02sk/proza/sanitizer-policy.json` for sanitisers in other languages.
- A host bundle with `createEditor`, Vue and Reka UI included, loads about 209 kB of gzipped JavaScript up front. Code highlighting, the character table and the Word importer load when first used.

### Editing

- Text, media, layout, table and utility blocks, with a `/` menu, an inserter, block options, an outline and a status line.
- Selection across blocks, with copy, cut, paste and formatting over the whole range.
- Import from Word, Google Docs, LibreOffice, Excel, TinyMCE and `.docx` files.
- Find and replace, special characters and emoji, word count, a preview of the published page, read-only mode, draft recovery, block locking, style variants and block transforms.
- An accessibility checker with repairs that undo in one step, and an optional rule that blocks saving while errors remain.

### Integration

- Enhance a `<textarea>`, use the custom element or the Vue component; all three submit with the form and respect `required` and `readonly`.
- Hooks for block changes, upload progress and the host's own media library.
- A plugin API for blocks, formats, commands, toolbar buttons, block options, import rules, checker rules, locales and embed providers.
- English and Slovak interface; the published page's labels follow the content's language.

### Security

- Pasted HTML, imported files and stored JSON are validated, and the work they cost grows with their size, never with numbers inside them.
- Output goes through one tag and attribute allow-list, which `sanitizeElement()` and `sanitizer-policy.json` export for your server.
- Raw HTML is off by default. When on, the editor previews it in a sandboxed frame.
- Runs under a strict Content Security Policy: no `unsafe-inline`, no `unsafe-eval`.
