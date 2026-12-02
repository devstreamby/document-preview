import type { PreviewPrintResult } from "../types";
import {
    getPageContainers,
    OUTER_ZOOM_BOX_SELECTOR,
    PAGE_AREA_SELECTOR,
    PAGE_CONTAINER_SELECTOR,
    PAGE_SIDE_ATTR,
    PRINT_PAGE_ATTR,
    PRINT_PAGE_SKIP_ATTR,
    SPREAD_CONTAINER_SELECTOR,
    UNPAIRED_PAGE_ATTR,
} from "./vivliostyleDom";
import { isIOSClient, printIosPreparedDocument } from "./vivliostylePrintIos";

/** Height shaved from each desktop Safari print sheet so rounding never overflows the page. */
const SAFARI_SHEET_SAFETY_GAP_PX = 2;

const isSkippablePrintPage = (element: HTMLElement): boolean => {
    if (element.hasAttribute(UNPAIRED_PAGE_ATTR)) {
        return true;
    }

    // Facing-page placeholders in spread layout.
    if (element.getAttribute(PAGE_SIDE_ATTR) && !element.querySelector(PAGE_AREA_SELECTOR)) {
        return true;
    }

    const area = element.querySelector(PAGE_AREA_SELECTOR);
    if (!area) {
        return true;
    }

    const hasDocument = Boolean(
        element.querySelector("[data-document-id], [data-document-group-key], .document, table, img"),
    );
    if (hasDocument) {
        return false;
    }

    const text = (area.textContent || "").replace(/\s+/g, " ").trim();
    return text.length < 2;
};

const countPrintablePageContainers = (doc: Document): number => {
    const marked = doc.querySelectorAll(`${PAGE_CONTAINER_SELECTOR}[${PRINT_PAGE_ATTR}]`).length;
    if (marked > 0) {
        return marked;
    }
    return getPageContainers(doc).filter((element) => !isSkippablePrintPage(element)).length;
};

/** Inline style properties the print surface may change; restored after printing. */
const PRINT_TOUCHED_STYLE_PROPERTIES = [
    "display",
    "overflow",
    "width",
    "height",
    "max-width",
    "max-height",
    "page-break-before",
    "break-before",
] as const;

type InlineStyleSnapshot = {
    element: HTMLElement;
    entries: { property: string; value: string; priority: string }[];
};

const snapshotInlineStyle = (element: HTMLElement): InlineStyleSnapshot => ({
    element,
    entries: PRINT_TOUCHED_STYLE_PROPERTIES.map((property) => ({
        property,
        value: element.style.getPropertyValue(property),
        priority: element.style.getPropertyPriority(property),
    })),
});

const restoreInlineStyle = ({ element, entries }: InlineStyleSnapshot): void => {
    for (const { property, value, priority } of entries) {
        if (value) {
            element.style.setProperty(property, value, priority);
        } else {
            element.style.removeProperty(property);
        }
    }
};

/** Desktop Safari only: iOS prints through its own tab, other browsers keep the default sheet breaks. */
const isDesktopSafari = (frameWindow: Window, openerWindow: Window): boolean => {
    if (isIOSClient(frameWindow) || isIOSClient(openerWindow)) {
        return false;
    }
    const { userAgent } = frameWindow.navigator;
    return /Safari/i.test(userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(userAgent);
};

const attachPrintCleanup = (frameWindow: Window, restore: () => void): (() => void) => {
    const onAfterPrint = () => {
        cleanup();
    };

    const mediaQuery = frameWindow.matchMedia?.("print");
    const onMediaChange = (event: MediaQueryListEvent) => {
        if (!event.matches) {
            cleanup();
        }
    };

    let cleaned = false;
    const cleanup = () => {
        if (cleaned) {
            return;
        }
        cleaned = true;
        frameWindow.removeEventListener("afterprint", onAfterPrint);
        mediaQuery?.removeEventListener?.("change", onMediaChange);
        restore();
    };

    frameWindow.addEventListener("afterprint", onAfterPrint);
    mediaQuery?.addEventListener?.("change", onMediaChange);

    // Safety net if the browser never fires afterprint (some WebKit builds).
    frameWindow.setTimeout(cleanup, 120_000);

    return cleanup;
};

/**
 * Mark printable pages, hide empty/unpaired sheets, force visibility for print dialog,
 * then restore previous inline display / markers on `afterprint`.
 * Print rules themselves live in the host stylesheet (`VIVLIOSTYLE_HOST_PRINT_CSS`) and
 * match the markers set here.
 *
 * Sheets are separated with `break-before` (not `break-after`): a full-page sheet followed by
 * a forced break-after yields a blank page in WebKit. Desktop Safari sheets are also slightly
 * shorter than the page so sub-pixel rounding never spills onto the next one.
 */
const prepareIframePrintSurface = (
    frameWindow: Window,
    frameDocument: Document,
    desktopSafari: boolean,
): (() => void) => {
    const snapshots: InlineStyleSnapshot[] = [];
    const markedPages: HTMLElement[] = [];

    const zoomBox = frameDocument.querySelector<HTMLElement>(OUTER_ZOOM_BOX_SELECTOR);
    const spread = frameDocument.querySelector<HTMLElement>(SPREAD_CONTAINER_SELECTOR);
    for (const element of [zoomBox, spread]) {
        if (!element) {
            continue;
        }
        snapshots.push(snapshotInlineStyle(element));
        // Screen-stack sets these with !important; stylesheet @media print cannot override them.
        for (const property of ["width", "height", "overflow", "max-width", "max-height"]) {
            element.style.removeProperty(property);
        }
    }

    const containers = getPageContainers(frameDocument);
    const printable = containers.filter((element) => !isSkippablePrintPage(element));

    containers.forEach((element) => {
        snapshots.push(snapshotInlineStyle(element));
        element.removeAttribute(PRINT_PAGE_ATTR);
        element.removeAttribute(PRINT_PAGE_SKIP_ATTR);

        if (!printable.includes(element)) {
            element.setAttribute(PRINT_PAGE_SKIP_ATTR, "true");
            element.style.display = "none";
            return;
        }

        element.setAttribute(PRINT_PAGE_ATTR, "true");
        markedPages.push(element);

        // Lock unscaled layout box (offset*), not scaled getBoundingClientRect — screen preview is scaled.
        if (desktopSafari) {
            // Sub-pixel rounding: a sheet taller than the page area spills a sliver onto the next page.
            if (element.offsetWidth > 0) {
                element.style.width = `${element.offsetWidth}px`;
            }
            if (element.offsetHeight > 0) {
                element.style.height = `${Math.max(1, element.offsetHeight - SAFARI_SHEET_SAFETY_GAP_PX)}px`;
            }
        } else {
            if (!element.style.width && element.offsetWidth > 0) {
                element.style.width = `${element.offsetWidth}px`;
            }
            if (!element.style.height && element.offsetHeight > 0) {
                element.style.height = `${element.offsetHeight}px`;
            }
        }
        // Clipped sheet box = exactly one sheet per page.
        element.style.overflow = "hidden";

        if (frameWindow.getComputedStyle(element).display === "none") {
            element.style.display = "block";
        }
    });

    // Skipped pages may sit between containers, so sibling CSS (`+`) is unreliable.
    markedPages.slice(1).forEach((element) => {
        element.style.setProperty("page-break-before", "always", "important");
        element.style.setProperty("break-before", "page", "important");
    });

    const restore = () => {
        snapshots.forEach(restoreInlineStyle);
        containers.forEach((element) => {
            element.removeAttribute(PRINT_PAGE_ATTR);
            element.removeAttribute(PRINT_PAGE_SKIP_ATTR);
        });
    };

    return attachPrintCleanup(frameWindow, restore);
};

/** Print the laid-out CoreViewer iframe (all pages). */
export const printVivliostyleIframe = (iframe: HTMLIFrameElement): PreviewPrintResult => {
    const frameWindow = iframe.contentWindow;
    const frameDocument = iframe.contentDocument;
    if (!frameWindow || !frameDocument) {
        return { ok: false, reason: "Vivliostyle preview iframe has no contentWindow/contentDocument" };
    }

    const openerWindow = iframe.ownerDocument.defaultView ?? frameWindow;
    let restorePrintSurface: (() => void) | null = null;
    try {
        restorePrintSurface = prepareIframePrintSurface(
            frameWindow,
            frameDocument,
            isDesktopSafari(frameWindow, openerWindow),
        );
        const pageCount = countPrintablePageContainers(frameDocument);
        if (pageCount < 1) {
            restorePrintSurface();
            return { ok: false, reason: "No Vivliostyle page containers ready for print" };
        }

        if (isIOSClient(openerWindow) || isIOSClient(frameWindow)) {
            const result = printIosPreparedDocument(frameDocument, openerWindow, pageCount, iframe.src);
            restorePrintSurface();
            return result;
        }

        frameWindow.print();
        return { ok: true, pageCount };
    } catch (error) {
        restorePrintSurface?.();
        return {
            ok: false,
            reason: error instanceof Error ? error.message : String(error),
        };
    }
};
