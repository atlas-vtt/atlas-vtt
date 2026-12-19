# Atlas Books

Atlas Books puts the PDF books you own into [Atlas VTT](https://github.com/atlas-vtt/atlas-vtt). They show up on the **Books** tab of Atlas's asset manager, and you read them in a panel over the map or in the DM screen. You can make tokens from the pictures in a book and show a piece of a page to your players.

## What you need

- Atlas VTT, installed and turned on. Atlas Books works with one version of Atlas's plugin interface. When your Atlas is too old or too new for it, opening a book tells you which of the two to update.
- Obsidian 1.8.7 or later on a desktop computer: Windows, macOS or Linux. Atlas Books does not run on phones or tablets.

## Add a book

- Drop a PDF onto Atlas's **Books** tab. A PDF from outside your vault is copied into the vault, into `atlas-vtt/collections/<collection>/books/`.
- Right-click a PDF in the file explorer and choose **Open as a book**.
- Run **Open a PDF as a book…** from the command palette and pick a PDF of your vault. **From your computer…** opens a PDF that stays outside the vault. After a restart that book asks for its PDF again, and **Find PDF** on its card points it there.
- Watch a folder of your vault. Every PDF put into it is added to a collection you choose. Add folders in the plugin's settings under **Watched folders**.

**Show books in Atlas VTT**, in the ribbon and the command palette, opens the Books tab.

## Read

Click a book's cover to open it. A book shows one page or two pages side by side. Space turns to the next pages and Shift+Space back.

- **Search**: press Ctrl+F (Cmd+F on a Mac) and type a page number or words from the pages. A page that is only a picture has no text to find.
- **Contents, bookmarks and highlights** are in the side panel. Bookmark the page you are on from the bar. Select text and pick a colour to highlight it.
- **Links**: copy a link to a page or a highlight and paste it into a note. With **Open book links in Atlas** turned on in the settings, the link opens the book in Atlas at that place. A book whose PDF is outside the vault has no links.

The book remembers the page you left it on, and its bookmarks and highlights.

## Make tokens

1. Open a book and turn on **Make tokens** in its bar.
2. Draw a square around a picture on a page. Each square is a token. Name it in the list of tokens.
3. Choose **Import**. The tokens go into a collection of Atlas's library, as tokens made in Atlas do.

**Undo import** takes the tokens of the last import out of Atlas's library again.

## Show a piece of a page to your players

1. Open Atlas's player window, or play at an online table.
2. Turn on **Show to players** in the book's bar and draw a box around the part of the page.
3. Choose **Show to players**.

Atlas shows it as it shows any image. It keeps one handout picture in `atlas-vtt/assets/handouts/` and replaces it with the next one you show.

## Read a book in the DM screen

In Atlas's DM screen, switch the pane from **Notes** to **Books** and pick a book. **Open book** opens it in a panel over the map.

## Where it keeps things

In the plugin's folder, `.obsidian/plugins/atlas-statblock-importer/`:

- `data.json`: the settings and the watched folders.
- `books.json`: your books, their collections and where their PDFs are.
- One file per book in each of `pdfs/` (its pages' sizes, contents and title), `covers/` (its cover), `reader/` (your page, bookmarks and highlights) and `drafts/` (tokens drawn and not imported yet). Each is named by the SHA-256 of the PDF.

A file the plugin cannot read is kept beside it as `<name>.unreadable.json` and never overwritten.

In your vault, Atlas writes the tokens you import into its library, the handout picture, and its own list of books in `atlas-vtt/.atlas-data/books.json`. The copies of PDFs you dropped from outside the vault are in `atlas-vtt/collections/<collection>/books/`.

**Forget book** on the Books tab leaves the book's PDF in the vault and the tokens you made from it in Atlas's library.

## What it never does

- It makes no network requests. Everything it runs is inside its `main.js`, and it loads no code from anywhere else.
- It reads files outside your vault only when you pick a PDF with **From your computer…** or drop one onto the Books tab.
- It never changes a PDF.
- It does not open a password-protected PDF.
- It needs no account and no payment, and it collects no usage data.

## Report a problem

Open an issue at https://github.com/atlas-vtt/atlas-vtt/issues. Say what you did, what you expected and what happened, and which versions of Obsidian, Atlas VTT and Atlas Books you use.

## MuPDF

Atlas Books reads PDFs with MuPDF 1.28.1 by Artifex Software, Inc., licensed under the GNU Affero General Public License, version 3 or later. MuPDF runs as WebAssembly in a worker.

`main.js` contains one long base64 string of about 6 MB. It is MuPDF's WebAssembly binary, the file `dist/mupdf-wasm.wasm` of the npm package `mupdf` 1.28.1, unmodified. The build gzips and base64-encodes it with `vite/mupdfBundle.mts`, so the plugin never loads code from anywhere else. The build also changes MuPDF's JavaScript loader so it cannot fetch code over the network or read it from disk. Each change is listed in `vite/mupdfBundle.mts`, and the build fails if one of them no longer applies. The SHA-256 of the binary is:

```
5a30ef7b027f541ea8fc54e7c73f16414b0b59940741a12efe5e55f1fd0a99d7
```

To check a release yourself, put its `main.js` into `dist/` in a copy of this repository and run:

```
npm ci
npm run verify:mupdf
```

`scripts/verify-mupdf.js` unpacks the string and compares it byte for byte with `node_modules/mupdf/dist/mupdf-wasm.wasm`.

## Build from source

With Node.js 22:

```
npm ci
npm run build
```

The build writes `main.js`, `styles.css` and `manifest.json` to `dist/`. Atlas Books is developed in the Atlas VTT repository, in `plugins/statblock-importer/`.

## Licence

Copyright (C) 2026 Fabian Urbanek.

Atlas Books is free software. You can redistribute and modify it under the terms of the [GNU Affero General Public License, version 3](LICENSE) (`AGPL-3.0-only`) as published by the Free Software Foundation. It is distributed in the hope that it will be useful, but without any warranty. See the licence for details.

Additional permission under GNU AGPL version 3 section 7: if you modify this program, or any covered work, by linking or combining it with [Obsidian](https://obsidian.md) (or a modified version of that program), the licensors of this program grant you additional permission to convey the resulting work.

MuPDF, React and the other bundled packages keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The page-turn sounds are edited from "Turning Pages" by vartian on Freesound, released under CC0 1.0.

`main.js` contains Atlas VTT's statblock templates for 5E, Cairn, Draw Steel, Fate and one further system credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), which hold the fields and layout of a statblock, not rules text or creatures, and the names of the statblocks of the SRD 5.2.1. Atlas VTT arranged the stat block structure as an editable template.

- 5E (2014 rules): This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.
- 5E (2024 rules): This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
- Cairn: based on Cairn by Yochai Gal (https://cairnrpg.com), licensed under CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Atlas VTT adapted the creature format into an editable template; this template is available under CC BY-SA 4.0 or GPL-3.0.
- Draw Steel: the Draw Steel statblock template is an independent product published under the DRAW STEEL Creator License and is not affiliated with MCDM Productions, LLC. DRAW STEEL © 2026 MCDM Productions, LLC.
- Fate: this work is based on Fate Core System and Fate Accelerated Edition (found at https://www.faterpg.com/), products of Evil Hat Productions, LLC, developed, authored, and edited by Leonard Balsera, Brian Engard, Jeremy Keller, Ryan Macklin, Mike Olson, Clark Valentine, Amanda Valentine, Fred Hicks, and Rob Donoghue, and licensed for our use under the Creative Commons Attribution 3.0 Unported license (https://creativecommons.org/licenses/by/3.0/).
