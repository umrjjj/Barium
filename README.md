<div align="center">

<img src="icons/icon128.png" alt="Barium logo" width="96" height="96" />

# Barium

**Capture full pages or whole websites as Figma-ready screenshots.**

[![Version](https://img.shields.io/badge/version-1.0.0-blue)](../../releases)
[![License](https://img.shields.io/badge/license-Apache%202.0-green)](LICENSE)
[![Manifest](https://img.shields.io/badge/manifest-v3-orange)](manifest.json)
[![Chrome](https://img.shields.io/badge/Chrome-extension-4285F4?logo=googlechrome&logoColor=white)](#installation)

[Install](#installation) · [Features](#features) · [Usage](#usage) · [Permissions](#permissions) · [Contributing](#contributing)

</div>

---

## Overview

Barium takes full-page screenshots, top to bottom, of a single page or an entire website, at one or more viewport widths. The images are named and organised so you can drag them straight onto a Figma canvas.

<div align="center">
  <img src="assets/barium-demo.gif" alt="Barium demo" width="720" />
</div>

## Features

- **This page or whole site**: capture the current page, or crawl linked pages with a page limit and link depth (1 to 3).
- **Multiple widths in one run**: Desktop 1440, Laptop 1280, Tablet 768, Mobile 390, or your own custom width.
- **Figma-ready slices**: tall pages are cut into images of at most 4096 px.
- **Formats and resolution**: PNG, JPG or WebP, at 1x or 2x.
- **Cleaner captures**: scroll through the page to load lazy content, and optionally hide cookie bars, chat bubbles and sticky headers.
- **Organised output**: a ZIP with one folder per width, numbered files per page, and a `barium-manifest.json`.
- **Privacy-first**: everything runs on your device. Nothing is uploaded.

## Installation

Barium is not on the Chrome Web Store yet, so install it manually. It works in Chrome, Edge, Brave and other Chromium browsers.

1. Clone the repository
   ```bash
   git clone https://github.com/umrjjj/Barium.git
   cd Barium
   ```
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the project folder.
5. Pin **Barium** from the puzzle-piece menu.

## Usage

1. Open the website and click the **Barium** icon.
2. Choose **This page** or **Whole site**, pick one or more widths, and set resolution and format.
3. Press **Capture**. Previews appear as each page finishes.
4. Download the ZIP, or save pages one by one, then drag the images into Figma.

Chrome shows a "started debugging this browser" bar while Barium works. That is how it captures full pages, so leave it until the capture is finished.

## Permissions

| Permission | Why it's needed |
| --- | --- |
| `debugger` | Capture full-height screenshots at exact viewport widths. |
| `tabs` | Read the active tab's title and URL, and open pages while crawling. |
| `scripting` | Scroll the page and hide floating elements before capturing. |
| `storage` | Remember your settings. |
| `<all_urls>` | Capture whichever site you choose. |

## Tech Stack

- JavaScript, HTML and CSS (no framework, no build step)
- Chrome Extensions API (Manifest V3)
- A small bundled ZIP writer (`lib/zip.js`)

## Project Structure

```
Barium/
├── manifest.json
├── popup.html / popup.css / popup.js     # toolbar popup and settings
├── studio.html / studio.css / studio.js  # capture progress and results window
├── theme.css
├── lib/zip.js                            # ZIP writer
├── icons/
├── assets/                               # demo.gif
├── LICENSE
└── README.md
```

## Development

There is nothing to build. Edit the files, then press the reload button for Barium on `chrome://extensions`.

## Contributing

Contributions are welcome.

1. Fork the repo
2. Create a branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m "Add your feature"`
4. Push and open a Pull Request

## Privacy

Barium runs entirely in your browser. Screenshots are created and zipped on your device, and your settings are stored locally. Nothing is uploaded.

## License

Distributed under the Apache License 2.0. See [`LICENSE`](LICENSE) for details.

## Author

**Umar Mujtaba**
GitHub: [@umrjjj](https://github.com/umrjjj) · LinkedIn: [Umar Mujtaba](https://www.linkedin.com/in/umar-mujtaba-saeed)

---

<div align="center">
  <sub>If Barium is useful to you, consider giving it a ⭐</sub>
</div>
