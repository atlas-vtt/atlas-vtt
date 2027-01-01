<p align="center">
  <img src=".github/images/atlas-vtt-icon.webp" alt="Atlas VTT - Books icon" width="160" height="160">
</p>

# Atlas VTT - Books

Read your tabletop RPG PDFs right inside [Atlas VTT](https://github.com/atlas-vtt/atlas-vtt). Your rulebooks, bestiaries and adventures live on the **Books** tab of Atlas's asset manager — ready to open over the battle map, pop into a second window or keep beside your statblocks in the DM screen. Crop monster art into tokens, pull maps off single pages or two-page spreads, pin book pages directly onto your maps and show handouts to your players without leaving Obsidian.

Like Atlas VTT itself, Atlas VTT - Books is free, open source and completely offline. Your PDFs stay on your machine, in your vault, with no account and no network requests.

The full guides, with screenshots and clips of every feature, are on **[atlas-vtt.dev/docs/guides/books](https://atlas-vtt.dev/docs/guides/books)**.

## Read right over the map

![Atlas VTT - Books showing Cairn - Warden's Guide in a floating two-page spread over a battle map, with its contents sidebar open](.github/images/books-reader.webp)

Open any book from the **Books** tab to read it in a floating panel right over your scene. Flip through one page or two facing pages side by side, pop the book into its own window (**Open in new window**), open a second view of the same book (<kbd>D</kbd>), hide the chrome with **Zen mode**, stash it into the corner (<kbd>M</kbd>) to bring back anytime — even across restarts — or close it (<kbd>W</kbd>).

- **Page appearance:** Switch between **Original**, **Sepia** and **Dark** reading tones, trim margins (**Full**, **Auto** or **Custom**), pair the first page with the second so maps printed across two facing pages line up, and toggle optional PDF layers.
- **Click-to-roll dice:** Click dice formulas printed on a page (`2d6+3`, `1d20`, …) to roll them straight into Atlas VTT.
- **Built for heavy RPG PDFs:** Powered by MuPDF WebAssembly in background workers, with fast page turning, smooth zoom and pan, and instant thumbnail browsing.
- **Languages:** English, German, Spanish, French, Italian, Portuguese, Russian and Chinese. Atlas VTT - Books follows Obsidian's language.

## Search, highlights and Markdown notes

![Searching thumbnails and page text with instant match highlights, coloured passage highlights and an attached Markdown note popover](.github/images/books-search-highlights.webp)

- **Instant search:** Press <kbd>Ctrl+F</kbd> (<kbd>Cmd+F</kbd> on macOS) to search the whole book or **Search all books** across your entire library. Press <kbd>F</kbd> to search only the pages currently in view.
- **Resizable sidebar:** Keep **Contents**, **Bookmarks** (<kbd>B</kbd>) and **Highlights** beside the spread, and drag the divider to resize it. Use **Change view** on the **Contents** tab to switch between **All entries**, **Chapters only** and **Thumbnails** — and search directly in **Thumbnails** to filter pages by text or page number with matched terms highlighted on the thumbnails and on the page.
- **Highlights and Markdown notes:** Select any passage to highlight it in colour, then attach Markdown notes right on the highlight — with full Obsidian formatting and `[[wikilinks]]` back into your campaign vault.

## Turn book art into tokens and maps

![Token creator drawing circular frames around monster illustrations and Map creator capturing a dungeon map from a spread](.github/images/books-tokens-maps.webp)

### Token creator

Open **Token creator** in the book's bar and click a monster or NPC on any page, or drag from its middle to draw a square around it (hold **Alt**, or **Option** on a Mac, to draw it from a corner). Books cuts the creature out: the page's background and text go, and the figure lifts off the page into your token list. Click it again for another reading, such as the rider without the horse. **Touch up** adds or erases parts with a brush where a painted scene needs a hint, and **Keep background** takes the square as printed. The cutting runs on your device, without any network access.

Name your tokens in the strip on the right and click **Import**. Atlas's token creator opens with them, framed in Atlas's token ring and tagged with the book's name, for ring, background, Overflow, 3D and collection. They are in your library once you press **Create** there, and the asset manager shows them. Close it instead, and nothing was made: your squares stay in the book. **Undo import** cleanly reverses the last batch if you change your mind.

![Drawing a token frame around a creature portrait and naming it in Token creator](.github/images/books-token-crop.gif)

### Map creator

Open **Map creator**, click an embedded map image or drag a box across a single page or across two facing pages in **Two-page layout**. Atlas stitches spread halves together seamlessly without the spine shadow, shows a live preview where you can rotate sideways-printed maps in 90° steps, and adds the map — or creates a ready-to-play scene (**Add & create scene**) — tagged with the book's name.

## Pin pages to maps and share handouts

![A book-page note pin on a tavern battle map with a pinned zoomable page preview beside a double-page Create handout selection](.github/images/books-handouts-pins.webp)

- **Map pins linked to book pages:** Link any GM note pin on a battle map to a specific book page or named bookmark. Hold <kbd>Ctrl</kbd>/<kbd>Cmd</kbd> over the pin to open a zoomable page preview, pin it onto the map to keep it open, stash it (<kbd>M</kbd>) alongside your stashed books, or jump straight into the full book with **Open in book**.
- **Handouts for players:** Turn on **Create handout** (<kbd>H</kbd>), click an illustration or drag a box across one page or a two-page spread, and click **Show to players** to display it in Atlas's player window or online table.
- **Vault note links:** Copy a link to any page (<kbd>L</kbd>) or highlight and paste it into your Obsidian notes. With **Open book links in Atlas** turned on, clicking it opens the book directly at that page or passage.
- **DM screen:** Switch the right pane of Atlas's DM screen from **Notes** to **Books** to keep a rulebook open right beside the active encounter's statblocks.

![Previewing, zooming, pinning and stashing a book page linked to a map pin](.github/images/books-pin-preview.gif)

## Every book, in your collections

![The Books tab in Atlas VTT's Asset Manager showing book covers, tags and cross-book search results](.github/images/books-library.webp)

Organise your PDFs in Atlas collections with folders and tags, just like your scenes, maps and tokens:

- **Drop a PDF** onto the **Books** tab (files from outside your vault are copied into `atlas-vtt/collections/<collection>/books/`).
- **Open any vault PDF** by right-clicking it in Obsidian's file explorer (**Open as a book**) or running **Open a PDF as a book** from the command palette (**From your computer** opens a PDF without copying it into the vault).
- **Watch folders** in **Settings → Atlas VTT - Books → Watched folders** so every PDF dropped into a vault folder is added automatically to the collection you choose.
- **Search all books** right from the **Books** tab search bar or via the **Search all books** command.

## Install

Requires **Atlas VTT** (installed and enabled) and **Obsidian 1.8.7 or newer on desktop** (Windows, macOS or Linux). Atlas VTT - Books does not run on phones or tablets.

1. Open **Settings → Community plugins** and turn off **Restricted mode** if it is enabled.
2. Select **Browse** and search for **Atlas VTT - Books**.
3. Select **Install**, then **Enable**.

<details>
<summary>Manual installation</summary>

Download `main.js`, `manifest.json` and `styles.css` from a [GitHub release](https://github.com/atlas-vtt/atlas-books/releases). Place them in `<your vault>/.obsidian/plugins/atlas-books/`, then enable **Atlas VTT - Books** under **Settings → Community plugins**.

</details>

## Privacy and storage

- **Zero network requests:** Everything runs locally inside `main.js`. No telemetry, no analytics, no accounts, no external code loading.
- **Non-destructive:** Your PDFs are never modified. **Delete book…** removes the book from Atlas's library while keeping your tokens, maps and PDF (unless you tick **Also move the PDF to the trash**).
- **Files outside the vault:** Only read when you pick a PDF with **From your computer** or drop one onto the **Books** tab. Password-protected PDFs are not opened.

<details>
<summary>Where files are stored</summary>

In `.obsidian/plugins/atlas-books/`:

- `data.json`: settings, stashed books and watched folders.
- `books.json`: your books, their collections and where their PDFs live.
- Per-book caches in `pdfs/`, `covers/`, `search/`, `reader/` (page, bookmarks, highlights and notes) and `drafts/` (in-progress token crops), each named by the PDF's SHA-256.

In your vault, Atlas stores imported tokens and maps in its library, the active handout in `atlas-vtt/assets/handouts/`, its book list in `atlas-vtt/.atlas-data/books.json`, and copies of PDFs dropped from outside the vault in `atlas-vtt/collections/<collection>/books/`.

If you previously used the pre-release **Atlas Statblock Importer**, Atlas VTT - Books automatically copies your books, settings and drafts from `.obsidian/plugins/atlas-statblock-importer/` on first start and notifies you once so you can uninstall the old plugin.

</details>

## MuPDF

Atlas VTT - Books reads PDFs with MuPDF 1.28.1 by Artifex Software, Inc., licensed under the GNU Affero General Public License, version 3 or later. MuPDF runs as WebAssembly in a worker.

`main.js` contains one base64 string of about 6 MB: the unmodified `dist/mupdf-wasm.wasm` binary from the npm package `mupdf` 1.28.1, gzipped and embedded at build time via `vite/mupdfBundle.mts` so the plugin never loads code over the network or from disk. The SHA-256 of the binary is:

```
5a30ef7b027f541ea8fc54e7c73f16414b0b59940741a12efe5e55f1fd0a99d7
```

To verify a release yourself, place its `main.js` in `dist/` in a checkout of this repository and run:

```bash
npm ci
npm run verify:mupdf
```

`scripts/verify-mupdf.js` unpacks the string and compares it byte for byte against `node_modules/mupdf/dist/mupdf-wasm.wasm`.

## Build from source

With Node.js 22:

```bash
npm ci
npm run build
```

The build writes `main.js`, `styles.css` and `manifest.json` to `dist/`. Atlas VTT - Books is developed in the Atlas VTT monorepo under `plugins/statblock-importer/`.

## Report a problem

Open an issue at [atlas-vtt/atlas-vtt/issues](https://github.com/atlas-vtt/atlas-vtt/issues). Include what you did, what you expected, what happened, and your versions of Obsidian, Atlas VTT and Atlas VTT - Books.

## Licence

Copyright (C) 2026 Fabian Urbanek.

Atlas VTT - Books is free software. You can redistribute and modify it under the terms of the [GNU Affero General Public License, version 3](LICENSE) (`AGPL-3.0-only`) as published by the Free Software Foundation. It is distributed in the hope that it will be useful, but without any warranty. See the licence for details.

Additional permission under GNU AGPL version 3 section 7: if you modify this program, or any covered work, by linking or combining it with [Obsidian](https://obsidian.md) (or a modified version of that program), the licensors of this program grant you additional permission to convey the resulting work.

MuPDF, React and the other bundled packages keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The page-turn sounds are edited from "Turning Pages" by vartian on Freesound, released under CC0 1.0.
