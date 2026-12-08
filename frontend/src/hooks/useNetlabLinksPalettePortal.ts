import { useEffect, useState } from "react";

/**
 * netlab links replace clab-ui's generic "Networks" section inside the palette's Nodes tab. clab-ui has no
 * per-section replacement prop, so this finds the section by its visible label, hides it, and returns a container
 * placed before it for the netlab section. Upstream ask: a palette section slot.
 */
export function useNetlabLinksPalettePortal(): HTMLElement | null {
    const [netlabLinksPaletteContainer, setNetlabLinksPaletteContainer] = useState<HTMLElement | null>(null);

    useEffect(() => {
        const PORTAL_ID = "netlab-links-palette-portal";
        const HIDDEN_ATTR = "data-netlab-hidden-networks-section";
        let active = true;
        let mutationObs: MutationObserver | null = null;

        const hide = (element: Element | null | undefined) => {
            if (!(element instanceof HTMLElement)) return;
            if (element.dataset.netlabHiddenNetworksSection !== "true") {
                element.dataset.netlabHiddenNetworksSection = "true";
            }
            if (element.style.display !== "none") {
                element.style.display = "none";
            }
        };

        const restoreHidden = () => {
            document.querySelectorAll<HTMLElement>(`[${HIDDEN_ATTR}="true"]`).forEach((element) => {
                element.style.display = "";
                delete element.dataset.netlabHiddenNetworksSection;
            });
        };

        const findNetworksHeader = (): HTMLElement | null => {
            const panel = document.querySelector<HTMLElement>("[data-testid='context-panel']");
            if (!panel) return null;
            return Array.from(panel.querySelectorAll<HTMLElement>("div")).find((element) => (
                element.textContent?.trim() === "Networks" &&
                element.nextElementSibling instanceof HTMLElement &&
                element.nextElementSibling.nextElementSibling instanceof HTMLElement
            )) ?? null;
        };

        const inject = () => {
            const header = findNetworksHeader();
            const parent = header?.parentElement;
            if (!active || !header || !parent) {
                setNetlabLinksPaletteContainer((current) => current?.isConnected ? current : null);
                return false;
            }

            let portal = document.getElementById(PORTAL_ID) as HTMLElement | null;
            if (!portal) {
                portal = document.createElement("div");
                portal.id = PORTAL_ID;
                portal.style.cssText = "width:100%;";
            }
            if (portal.parentElement !== parent || portal.nextSibling !== header) {
                parent.insertBefore(portal, header);
            }

            hide(header);
            hide(header.nextElementSibling);
            hide(header.nextElementSibling?.nextElementSibling);
            document.querySelectorAll<HTMLElement>(`[${HIDDEN_ATTR}="true"]`).forEach((element) => {
                if (element !== header && element !== header.nextElementSibling && element !== header.nextElementSibling?.nextElementSibling) {
                    element.style.display = "";
                    delete element.dataset.netlabHiddenNetworksSection;
                }
            });
            setNetlabLinksPaletteContainer(portal);
            return true;
        };

        let pendingFrame = 0;
        const scheduleInject = () => {
            if (pendingFrame) return;
            pendingFrame = requestAnimationFrame(() => {
                pendingFrame = 0;
                inject();
            });
        };

        scheduleInject();
        mutationObs = new MutationObserver(scheduleInject);
        mutationObs.observe(document.body, { childList: true, subtree: true });

        return () => {
            active = false;
            if (pendingFrame) cancelAnimationFrame(pendingFrame);
            mutationObs?.disconnect();
            document.getElementById(PORTAL_ID)?.remove();
            restoreHidden();
            setNetlabLinksPaletteContainer(null);
        };
    }, []);

    return netlabLinksPaletteContainer;
}
