# `@devstreamby/document-preview`

Opaque Vivliostyle CoreViewer preview session for single-page apps.

**License: AGPL-3.0** (see `LICENSE`, `NOTICE`). Depends on `@vivliostyle/core` `2.47.0` (shipped as a package dependency — consumers do not need a direct Core entry in their `package.json`).

## Public API

```ts
import {
  loadDocumentPreview,
  type PreviewSession,
} from "@devstreamby/document-preview";

const session = await loadDocumentPreview(
  iframe,
  { htmlContent },
  {
    userAgentRootURL: `${basePath}/vivliostyle/resources/`,
    // optional — see §5 QR slots
    qr: {
      encode: async (payload) => buildQrDataUrl(payload),
    },
  },
);

session.goToPage(2);
session.print();
session.dispose();
```

- Blank host iframe (app-owned static HTML) must contain `#vivliostyle-viewer-viewport`.
- Does **not** export `CoreViewer` or other `@vivliostyle/core` types.
- UI chrome (modal, i18n, UI kit) stays in the consuming app.

## HTML document contract

`loadDocumentPreview` expects a **full HTML document string** (ideally with `<!DOCTYPE html>`). Before CoreViewer load, the package prepares the HTML and, after layout, fills running / pagination / signature slots.

Use CSS paged media (`@page`, `position: running()`, margin boxes) as with Vivliostyle. On top of that, mark structure with the classes/attributes below so package adapters can find content.

### 1. Document roots and grouping

Wrap each logical document (or use body as fallback):

| Marker | Role |
| --- | --- |
| `[data-document-id]` or `.document` | Document root. Running slots without a group are hoisted to the start of this root. |
| `.document_{id}` | Optional class mirror of the document id (also used when resolving pages for signatures). |
| `[data-document-group-key]` | Groups pages for **pagination** (page N of M **within the group**). |
| `[data-document-subgroup-key]` | Subgroup root for **group running** slots; group runners are moved to the start of this element. |

```html
<div class="document document_abc" data-document-id="abc" data-document-group-key="report-1">
  <div data-document-subgroup-key="section-a">
    <!-- subgroup content + optional group running slots -->
  </div>
</div>
```

### 2. Running slots (headers / footers / margin content)

Use class `running-slot` for elements that participate in `position: running()` / margin-box fill.

**Document-level** (no group) — apply on every page of the document:

```html
<div
  class="running-slot"
  data-running-type="header"
  style="position: running(header)">
  Document title
</div>
```

The package **hoists** these to the beginning of `[data-document-id]` / `.document` so running() works from the first page.

**Group-level** — different content per subgroup:

```html
<div
  class="running-slot"
  data-running-type="group"
  data-running-group="section-a"
  style="position: running(groupFooter)">
  Section A
</div>
```

Rules:

- Prefer both `data-running-group` and a parent `[data-document-subgroup-key]` with the **same key**.
- `data-running-type="group"` is treated as a group slot even without `data-running-group` if the slot sits under `[data-document-subgroup-key]`.
- After layout, group HTML is copied only into existing `.running-slot[data-running-type="…"]` on matching pages (never into an arbitrary margin box by name).

### 3. Pagination slots

```html
<span
  class="pagination-slot"
  data-pagination-mode="no-first"
  data-pagination-template="Page [[pageNumber]] / [[pageTotal]]">
  Page [[pageNumber]] / [[pageTotal]]
</span>
```

| Piece | Meaning |
| --- | --- |
| `.pagination-slot` | Slot to fill after layout. |
| `[[pageNumber]]` / `[[pageTotal]]` | Placeholders replaced with 1-based indices. |
| `data-pagination-template` | Optional; stored so re-fills keep the template. |
| `data-pagination-mode="no-first"` | Hide pagination on the first page of the group (slot removed). |

Numbering:

- Pages with the same `[data-document-group-key]` share one N/M sequence.
- Pages without a group key are numbered together as one sequence.

The package only fills existing `.pagination-slot` nodes after layout. Wire `@page` margin boxes with `content: element(...)` yourself — there is no inject into `@bottom-right` (or any other box) when a slot is missing.

### 4. Page signatures (footers injected after layout)

Declare signatures in source HTML; they are **removed before layout**, then injected onto the last fitting page of that document:

```html
<div
  class="page-signature"
  data-signature-document="abc"
  data-signature-real-margin-bottom="15mm"
  data-signature-layout-margin-bottom="42mm">
  <div class="signature-footer">…</div>
</div>
```

| Attribute | Required | Default | Meaning |
| --- | --- | --- | --- |
| `.page-signature` | yes | — | Signature block to extract. |
| `data-signature-document` | yes | — | Must match `data-document-id` / `.document_{id}`. |
| `data-signature-real-margin-bottom` | no | `15mm` | Bottom margin after inject. |
| `data-signature-layout-margin-bottom` | no | `42mm` | Extra space reserved during layout. |

One signature source per `data-signature-document` (first wins). Inner markup is preserved when re-injected (for example `.signature-footer` / flex footer wrappers used by the consuming app).

### 5. QR slots

Reusable after-layout fill for per-page QR markers. The package discovers slots, stamps page indices, and optionally injects images via an app-supplied encoder (logo / persistence stay in the app).

**Markup** (either marker works; both may be combined):

```html
<div
  class="qr-code-slot running-slot"
  data-running-type="qr"
  data-documentid="123"
  data-targettype="1"
  data-targetid="abc"
  style="position: running(qrCode)">
</div>
```

| Piece | Meaning |
| --- | --- |
| `.qr-code-slot` | Slot marker (kept for template compatibility). |
| `data-running-type="qr"` | Optional running-slot form (margin-box / `position: running()`). |
| Other `data-*` | Opaque key/value merged into the encode payload (except `data-running-type`). |

**After layout** the package sets:

- `data-page` — 1-based index within `[data-document-group-key]` (same rules as pagination)
- `data-page-total` — group length

Stamping applies to every discovered QR slot. Image inject (when `qr.encode` is set) prefers slots inside Vivliostyle `[data-vivliostyle-page-margin-box]` so a `position: running()` source left in page content does not get a second visible QR.

**Encode option** (`PreviewLoadOptions.qr`):

```ts
qr?: {
  encode: (payload: Record<string, string>) => Promise<string>; // image data URL
}
```

- Payload always includes at least `page` and `pageTotal`, plus slot `data-*`.
- Identical payloads share one `encode` call (deduped).
- When `qr` is omitted, slots still get `data-page` / `data-page-total` so the app can encode later (e.g. on print) without a second layout.
- Hidden (`display: none`) non-`running-slot` copies are removed; filled slots get an `<img>` (100% contain) and `data-qr-content`.
- Inject mutates the existing slot node (does not `replaceWith` a new element).

### 6. Minimal skeleton

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    @page {
      size: A4;
      margin: 15mm;
      @bottom-left { content: element(groupFooter); }
      @bottom-right { content: element(pageNumber); }
    }
    .running-slot[data-running-type="group"] {
      position: running(groupFooter);
    }
    .pagination-slot {
      position: running(pageNumber);
    }
  </style>
</head>
<body>
  <div class="document document_abc" data-document-id="abc" data-document-group-key="report-1">
    <div class="running-slot" data-running-type="header" style="position: running(docHeader)">
      Report title
    </div>

    <div data-document-subgroup-key="section-a">
      <div
        class="running-slot"
        data-running-type="group"
        data-running-group="section-a">
        Section A
      </div>
      <table>…</table>
    </div>

    <span class="pagination-slot">Page [[pageNumber]] / [[pageTotal]]</span>

    <div
      class="qr-code-slot running-slot"
      data-running-type="qr"
      data-documentid="123"
      style="position: running(qrCode)">
    </div>

    <div class="page-signature" data-signature-document="abc">
      <div class="signature-footer">Signed…</div>
    </div>
  </div>
</body>
</html>
```

Wire `@page` margin boxes / `element(...)` names to your own `position: running(...)` identifiers; the package does not invent `@page` rules, pin styles, or visual styling CSS — it only **moves and fills** marked slots after Vivliostyle lays out pages.

### 7. What the package does not own

- UI chrome, i18n, routing.
- Generating report HTML (templates stay in the app).
- Blank-host URL / CSP nonce exclusion / `userAgentRootURL` (pass from the app).
- `@page` margin-box pin / alignment CSS (app or template styles).
- QR image generation / persistence — supply `options.qr.encode`, or stamp-only and encode in the app.
- Other domain widgets — emit final HTML into `htmlContent`.

## Host / CSP checklist

1. Serve an app-owned blank host whose body contains `<div id="vivliostyle-viewer-viewport"></div>`.
2. Point the preview iframe `src` at that host (same origin).
3. Pass `userAgentRootURL` ending with `/` (for example `${basePath}/vivliostyle/resources/`).
4. On nonce CSP hosts, exclude the blank-host path from style-nonce injection and allow `connect-src` `data:` / `blob:` as required by Vivliostyle.

## Develop / publish

GitHub repository (AGPL-3.0). CI: GitHub Actions. Registry: GitHub Packages (**private** package — auth required). See [docs/SETUP.md](docs/SETUP.md).

```bash
npm install
npm run typecheck
npm run build
```
