# Tests

| Command | What it checks |
|---|---|
| `node tests/script.test.js` | Backend rules: prices, PINs, blocked phones, photos, formulas in cells |
| `node tests/scale.test.js` | Search, today and admin give right answers on 20,000 bills without reading the whole Sheet |
| `python3 tests/pages.py` | Billing page and owner portal in a headless browser, with a pretend Sheet |
| `python3 tests/offline.py` | The app opens with no internet and picks up new code |

The first two need the backend script, which is private and **not** part of this repository (it holds the station key).
Put a copy at `./Code.gs` (ignored by git) or run with `CODE_GS=/path/to/Code.gs`.

The browser tests need `pip install playwright pillow`, `playwright install chromium`, and `pdftotext`.

## Where the page code lives

| File | Holds |
|---|---|
| `common.js` | Shared by both pages: the web app address, small helpers, light and dark mode |
| `staff.js` | Billing page |
| `admin.js` | Owner portal |
| `boot.js`, `a11y.js`, `dock.js` | Start-up, accessibility, bottom bar |

When you add a file, add it to `SHELL` in `sw.js` and raise the `CACHE` number.
