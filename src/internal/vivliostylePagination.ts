import {
    analyzePagesByGroup,
    getPageContainers,
    PAGE_CONTAINER_SELECTOR,
} from "./vivliostyleDom";

const PAGINATION_PLACEHOLDER_NUMBER = "[[pageNumber]]";
const PAGINATION_PLACEHOLDER_TOTAL = "[[pageTotal]]";

export const extractPaginationTemplate = (doc: Document): string | null => {
    const slot = doc.querySelector<HTMLElement>(".pagination-slot");
    if (!slot) {
        return null;
    }
    return slot.innerHTML || null;
};

const renderPaginationContent = (template: string, number: number, total: number): string =>
    template
        .split(PAGINATION_PLACEHOLDER_NUMBER)
        .join(String(number))
        .split(PAGINATION_PLACEHOLDER_TOTAL)
        .join(String(total));

const fillSlotPlaceholders = (
    slot: HTMLElement,
    number: number,
    total: number,
    fallbackTemplate?: string | null,
): void => {
    const mode = (slot.getAttribute("data-pagination-mode") || "").trim().toLowerCase();
    if (mode === "no-first" && number === 1) {
        slot.remove();
        return;
    }

    const display = slot.ownerDocument.defaultView?.getComputedStyle(slot).display;
    if (display === "none" && !slot.classList.contains("running-slot")) {
        slot.remove();
        return;
    }

    // Already-filled slots keep their template in an attribute; otherwise use the slot's own
    // placeholders, then the source template, then whatever the slot currently holds.
    const hasPlaceholders =
        slot.innerHTML.includes(PAGINATION_PLACEHOLDER_NUMBER) || slot.innerHTML.includes(PAGINATION_PLACEHOLDER_TOTAL);
    const template =
        slot.getAttribute("data-pagination-template") ||
        (hasPlaceholders ? slot.innerHTML : fallbackTemplate || slot.innerHTML);
    if (!slot.getAttribute("data-pagination-template") && template) {
        slot.setAttribute("data-pagination-template", template);
    }

    const content = renderPaginationContent(template, number, total);
    if (slot.innerHTML !== content) {
        slot.innerHTML = content;
    }
};

export const fillPaginationSlots = (previewDocument: Document, paginationTemplate: string | null = null): void => {
    const pages = getPageContainers(previewDocument);
    if (pages.length === 0) {
        return;
    }

    const analyzed = analyzePagesByGroup(pages);
    for (const entry of analyzed) {
        const slots = Array.from(entry.page.querySelectorAll<HTMLElement>(".pagination-slot"));
        for (const slot of slots) {
            fillSlotPlaceholders(slot, entry.number, entry.total, paginationTemplate);
        }
    }

    const orphanSlots = Array.from(previewDocument.querySelectorAll<HTMLElement>(".pagination-slot")).filter(
        (slot) => !slot.closest(PAGE_CONTAINER_SELECTOR),
    );
    if (orphanSlots.length === 0) {
        return;
    }

    const fallbackTotal = Math.max(pages.length, 1);
    orphanSlots.forEach((slot, index) => {
        fillSlotPlaceholders(slot, index + 1, fallbackTotal, paginationTemplate);
    });
};
