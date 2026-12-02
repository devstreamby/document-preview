import type { PreviewQrOptions } from "../types";
import {
    analyzePagesByGroup,
    getPageContainers,
    PAGE_AREA_SELECTOR,
    PAGE_CONTAINER_SELECTOR,
    PAGE_MARGIN_BOX_SELECTOR,
} from "./vivliostyleDom";

const QR_CODE_SLOT_CLASS = "qr-code-slot";
const QR_RUNNING_TYPE = "qr";

const QR_SLOT_SELECTOR = `.${QR_CODE_SLOT_CLASS}, [data-running-type="${QR_RUNNING_TYPE}"]`;

const isQrSlot = (element: HTMLElement): boolean =>
    element.classList.contains(QR_CODE_SLOT_CLASS) ||
    (element.getAttribute("data-running-type") || "").trim().toLowerCase() === QR_RUNNING_TYPE;

const isInPageMarginBox = (element: HTMLElement): boolean => Boolean(element.closest(PAGE_MARGIN_BOX_SELECTOR));

const isInPageContentArea = (element: HTMLElement): boolean =>
    Boolean(element.closest(PAGE_AREA_SELECTOR)) && !isInPageMarginBox(element);

const collectSlotPayload = (slot: HTMLElement, page: number, pageTotal: number): Record<string, string> => {
    const payload: Record<string, string> = {
        page: String(page),
        pageTotal: String(pageTotal),
    };

    for (const attr of Array.from(slot.attributes)) {
        const name = attr.name.toLowerCase();
        if (!name.startsWith("data-") || name === "data-running-type") {
            continue;
        }
        const key = name.slice("data-".length);
        if (!key || key === "page" || key === "page-total" || key === "pagetotal") {
            continue;
        }
        payload[key] = attr.value;
    }

    slot.setAttribute("data-page", payload.page);
    slot.setAttribute("data-page-total", payload.pageTotal);

    return payload;
};

const payloadCacheKey = (payload: Record<string, string>): string => {
    const keys = Object.keys(payload).sort();
    return keys.map((key) => `${key}=${payload[key]}`).join("&");
};

const injectQrImage = (slot: HTMLElement, dataUrl: string): void => {
    const img = slot.ownerDocument.createElement("img");
    img.src = dataUrl;
    img.alt = "QR Code";
    img.style.width = "100%";
    img.style.height = "100%";
    img.style.objectFit = "contain";
    img.style.display = "block";

    slot.setAttribute("data-qr-content", "1");
    slot.style.outline = "none";
    slot.style.background = "transparent";
    slot.style.padding = "0";
    slot.replaceChildren(img);
    slot.classList.add(QR_CODE_SLOT_CLASS);
};

/**
 * Stamp `data-page` / `data-page-total` on QR slots.
 * When `encode` is set, inject images; identical payloads share one encode call.
 */
export const fillQrSlots = async (
    previewDocument: Document,
    encode?: PreviewQrOptions["encode"],
): Promise<void> => {
    const pages = getPageContainers(previewDocument);
    if (pages.length === 0) {
        return;
    }

    const pageIndex = new Map<HTMLElement, { number: number; total: number }>();
    for (const entry of analyzePagesByGroup(pages)) {
        pageIndex.set(entry.page, { number: entry.number, total: entry.total });
    }

    const encodeCache = new Map<string, Promise<string>>();
    const tasks: Promise<void>[] = [];
    const fallbackTotal = Math.max(pages.length, 1);
    let orphanOrdinal = 0;

    const candidates = Array.from(previewDocument.querySelectorAll<HTMLElement>(QR_SLOT_SELECTOR)).filter(isQrSlot);
    const marginBoxSlots = candidates.filter(isInPageMarginBox);
    // Stamp page attrs on every QR slot; encode images only into margin boxes when present
    // so content-area `position: running()` sources do not get a second visible QR.
    const encodeTargets =
        marginBoxSlots.length > 0
            ? new Set(marginBoxSlots)
            : new Set(candidates.filter((slot) => !isInPageContentArea(slot)));

    for (const slot of candidates) {
        // Same as pagination: do not remove `position: running()` sources (display may be none).
        const display = slot.ownerDocument.defaultView?.getComputedStyle(slot).display;
        if (display === "none" && !slot.classList.contains("running-slot")) {
            slot.remove();
            continue;
        }

        const page = slot.closest<HTMLElement>(PAGE_CONTAINER_SELECTOR);
        const indexed = page ? pageIndex.get(page) : undefined;
        const number = indexed?.number ?? ++orphanOrdinal;
        const total = indexed?.total ?? fallbackTotal;
        const payload = collectSlotPayload(slot, number, total);

        if (!encode || !encodeTargets.has(slot) || slot.querySelector("img")) {
            continue;
        }

        const cacheKey = payloadCacheKey(payload);
        let encodePromise = encodeCache.get(cacheKey);
        if (!encodePromise) {
            encodePromise = encode(payload);
            encodeCache.set(cacheKey, encodePromise);
        }

        tasks.push(
            encodePromise.then((dataUrl) => {
                if (dataUrl) {
                    injectQrImage(slot, dataUrl);
                }
            }),
        );
    }

    if (tasks.length > 0) {
        await Promise.all(tasks);
    }
};
