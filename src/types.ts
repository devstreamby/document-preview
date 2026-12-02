/** Public load / session contracts for `@devstreamby/document-preview`. */

export type PreviewPageNav = {
    /** 1-based page index. */
    epage: number;
    epageCount: number;
    first: boolean;
    last: boolean;
};

export type PreviewLoadInput = {
    /** Full HTML document string (report / template output). */
    htmlContent: string;
};

export type PreviewQrOptions = {
    /**
     * Build a QR image data URL from the slot payload.
     * Payload always includes `page` and `pageTotal`, plus slot `data-*` keys.
     */
    encode: (payload: Record<string, string>) => Promise<string>;
};

export type PreviewLoadOptions = {
    /**
     * CoreViewer `userAgentRootURL` — directory URL ending with `/`.
     * Required for stable UA resolution on CSP hosts.
     */
    userAgentRootURL: string;
    /**
     * Optional QR fill after layout. When omitted, slots still receive page/pageTotal attrs.
     */
    qr?: PreviewQrOptions;
};

export type PreviewPrintResult = { ok: true; pageCount: number } | { ok: false; reason: string };

/**
 * Opaque session. CoreViewer stays private inside the package.
 */
export type PreviewSession = {
    getPageNav: () => PreviewPageNav;
    subscribeNav: (listener: (nav: PreviewPageNav) => void) => () => void;
    navigate: (direction: "previous" | "next") => void;
    goToPage: (epage: number) => void;
    print: () => PreviewPrintResult;
    dispose: () => void;
};