import { Suspense, lazy, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Box } from "@mui/material";

const ContainerlabExplorerView = lazy(() =>
  import("@containerlab/clab-ui/explorer").then((m) => ({ default: m.ContainerlabExplorerView }))
);

const MIN_WIDTH = 280;
const DEFAULT_WIDTH = 360;
const WIDTH_KEY = "netlab-ui.explorer.width";
const MOTION = "width 200ms cubic-bezier(0.4, 0, 0.2, 1)";

function maxWidth(): number {
  return Math.max(MIN_WIDTH, Math.floor(window.innerWidth / 2));
}

function readWidth(): number {
  try {
    const value = Number(window.localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(value) && value >= MIN_WIDTH ? value : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}

interface ExplorerSidebarProps {
  open: boolean;
  isPhone: boolean;
  /** Phone only: a tap on the strip of canvas left visible next to the explorer closes it. */
  onClose: () => void;
}

/**
 * The workspace explorer as clab-ui's `slots.sidebar`: its public explorer view in a pane the shell owns, so it can
 * be collapsed (from the header) and resized. On a phone it slides over the canvas instead of squeezing it.
 */
export function ExplorerSidebar({ open, isPhone, onClose }: ExplorerSidebarProps) {
  const [width, setWidth] = useState(readWidth);
  const [dragging, setDragging] = useState(false);
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    const clamp = () => setWidth((current) => Math.min(maxWidth(), Math.max(MIN_WIDTH, current)));
    clamp();
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
  }, []);

  const startResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    const left = handle.parentElement?.getBoundingClientRect().left ?? 0;
    handle.setPointerCapture(event.pointerId);
    setDragging(true);
    const move = (e: PointerEvent) => setWidth(Math.min(maxWidth(), Math.max(MIN_WIDTH, e.clientX - left)));
    const up = () => {
      setDragging(false);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      try {
        window.localStorage.setItem(WIDTH_KEY, String(Math.round(widthRef.current)));
      } catch {
        // Ignore persistence failures.
      }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }, []);

  const paneWidth = isPhone ? "calc(100% - 48px)" : `${width}px`;

  return (
    <>
      <Box
        data-testid="explorer-sidebar"
        aria-hidden={!open}
        {...(!open ? { inert: true } : {})}
        sx={{
          position: isPhone ? "absolute" : "relative",
          ...(isPhone ? { top: 0, bottom: 0, left: 0, zIndex: (theme) => theme.zIndex.drawer } : {}),
          width: open ? paneWidth : 0,
          flexShrink: 0,
          overflow: "hidden",
          borderRight: open ? 1 : 0,
          borderColor: "divider",
          bgcolor: "background.paper",
          boxShadow: isPhone && open ? 8 : "none",
          transition: dragging ? "none" : MOTION,
          "@media (prefers-reduced-motion: reduce)": { transition: "none" }
        }}
      >
        {/* Fixed width inside, so the tree does not reflow while the pane animates open or closed. */}
        <Box sx={{ width: isPhone ? "100%" : width, height: "100%", minWidth: isPhone ? 0 : MIN_WIDTH }}>
          <Suspense fallback={null}>
            <ContainerlabExplorerView />
          </Suspense>
        </Box>
        {!isPhone && open && (
          <Box
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize explorer"
            onPointerDown={startResize}
            sx={{
              position: "absolute",
              top: 0,
              right: 0,
              bottom: 0,
              width: 4,
              cursor: "col-resize",
              zIndex: 2,
              bgcolor: dragging ? "primary.main" : "transparent",
              opacity: dragging ? 0.4 : 1,
              "&:hover": { bgcolor: "primary.main", opacity: 0.3 }
            }}
          />
        )}
      </Box>
      {isPhone && open && (
        <Box
          aria-hidden
          onClick={onClose}
          sx={{ position: "absolute", inset: 0, zIndex: (theme) => theme.zIndex.drawer - 1, bgcolor: "rgba(0, 0, 0, 0.32)" }}
        />
      )}
    </>
  );
}
