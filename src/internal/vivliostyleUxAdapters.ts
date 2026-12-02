import type { CoreViewer, Payload } from "@vivliostyle/core";
import type { PreviewQrOptions } from "../types";
import { parseHtmlDocument } from "./vivliostyleDom";
import { extractPaginationTemplate, fillPaginationSlots } from "./vivliostylePagination";
import { fillQrSlots } from "./vivliostyleQrSlots";
import {
    extractGroupRunningSources,
    fillGroupRunningSlots,
    type VivliostyleGroupRunningSource,
} from "./vivliostyleRunningSlots";
import {
    clearInjectedSignatures,
    ensureInjectedSignatureViewStyles,
    ensureSourceDocumentStyles,
    extractSignatureSources,
    injectSignatures,
    type VivliostyleSignatureSource,
} from "./vivliostyleSignatures";

export type VivliostyleUxAdapterHandle = {
    dispose: () => void;
};

export type VivliostyleUxAdapterInput = {
    viewer: CoreViewer;
    previewDocument: Document;
    sourceHtml: string;
    qr?: PreviewQrOptions;
};

const INJECTED_SIGNATURE_HOST_SELECTOR = ".injected-signature-host";

const applyUxPasses = async (
    previewDocument: Document,
    sourceDocument: Document,
    signatureSources: VivliostyleSignatureSource[],
    groupRunningSources: VivliostyleGroupRunningSource[],
    paginationTemplate: string | null,
    force: boolean,
    qr?: PreviewQrOptions,
): Promise<void> => {
    ensureSourceDocumentStyles(previewDocument, sourceDocument);
    ensureInjectedSignatureViewStyles(previewDocument);

    const hasInjectedSignatures = Boolean(previewDocument.querySelector(INJECTED_SIGNATURE_HOST_SELECTOR));
    // Browser zoom / autoResize re-fires "loaded". Skip wipe+reinject when hosts survived.
    if (force || !hasInjectedSignatures) {
        clearInjectedSignatures(previewDocument);
        injectSignatures(previewDocument, signatureSources);
    }

    fillGroupRunningSlots(previewDocument, groupRunningSources);
    fillPaginationSlots(previewDocument, paginationTemplate);
    await fillQrSlots(previewDocument, qr?.encode);
};

/** Run UX adapters when pagination completes (`loaded` / `paginationprogress`). */
export const mountVivliostyleUxAdapters = (input: VivliostyleUxAdapterInput): VivliostyleUxAdapterHandle => {
    const { viewer, previewDocument, sourceHtml, qr } = input;

    const sourceDocument = parseHtmlDocument(sourceHtml);
    const signatureSources = extractSignatureSources(sourceDocument);
    const groupRunningSources = extractGroupRunningSources(sourceDocument);
    const paginationTemplate = extractPaginationTemplate(sourceDocument);
    let disposed = false;
    let scheduled = false;
    let applying = false;

    const runPass = (force: boolean) => {
        if (disposed || applying) {
            return;
        }
        applying = true;
        void applyUxPasses(
            previewDocument,
            sourceDocument,
            signatureSources,
            groupRunningSources,
            paginationTemplate,
            force,
            qr,
        ).finally(() => {
            applying = false;
        });
    };

    const schedulePass = () => {
        if (disposed || scheduled) {
            return;
        }
        scheduled = true;
        void Promise.resolve().then(() => {
            scheduled = false;
            runPass(false);
        });
    };

    // Initial pass only — autoResize is off; do not re-run UX on browser zoom.
    runPass(true);

    const onPaginationProgress = (payload: Payload) => {
        const fraction = typeof payload.fraction === "number" ? payload.fraction : 0;
        if (fraction >= 1) {
            schedulePass();
        }
    };

    viewer.addListener("paginationprogress", onPaginationProgress);

    return {
        dispose: () => {
            disposed = true;
            viewer.removeListener("paginationprogress", onPaginationProgress);
        },
    };
};
