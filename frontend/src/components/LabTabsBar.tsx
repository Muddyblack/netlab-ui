import React from "react";
import { Box, IconButton, Tooltip } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";

export interface LabTabsBarTab {
  id: string;
  title: string;
  subtitle?: string;
  path?: string;
  dirty?: boolean;
  /** A web page tab (Grafana): shows a button that opens it in a browser tab. */
  externalUrl?: string;
}

export interface LabTabsBarProps {
  activeTabId: string | null;
  tabs: LabTabsBarTab[];
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
}

const TAB_ICON_SX = { width: 20, height: 20, p: 0, color: "inherit", flexShrink: 0 } as const;

/**
 * Document tabs for the shell header. Styled from the MUI theme (which clab-ui maps onto its --vscode-* tokens), so
 * it follows light, dark and custom themes: the active tab takes the editor background, like the document below it.
 */
export function LabTabsBar({
  activeTabId,
  tabs,
  onActivate,
  onClose
}: LabTabsBarProps): React.JSX.Element | null {
  if (tabs.length === 0) {
    return null;
  }

  return (
    <Box
      role="tablist"
      aria-label="Open lab tabs"
      data-testid="lab-tabs"
      sx={{
        display: "flex",
        alignItems: "stretch",
        minWidth: 0,
        height: "100%",
        overflowX: "auto",
        overflowY: "hidden",
        scrollbarWidth: "none",
        "&::-webkit-scrollbar": { display: "none" }
      }}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        return (
          <Box
            key={tab.id}
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            data-testid={`lab-tab-${tab.id}`}
            title={tab.path ?? tab.title}
            onClick={() => onActivate(tab.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onActivate(tab.id);
              }
            }}
            onMouseDown={(event) => {
              if (event.button === 1) {
                event.preventDefault();
                onClose(tab.id);
              }
            }}
            sx={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              gap: 0.75,
              minWidth: { xs: 110, sm: 140 },
              maxWidth: 260,
              pl: 1.5,
              pr: 0.75,
              borderRight: 1,
              borderColor: "divider",
              bgcolor: active ? "background.default" : "transparent",
              color: active ? "text.primary" : "text.secondary",
              cursor: "pointer",
              userSelect: "none",
              flexShrink: 0,
              // The active tab opens into the document below: its accent sits on top, and it hides the header's
              // bottom border underneath it.
              "&::before": active ? {
                content: '""',
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: "2px",
                bgcolor: "primary.main"
              } : undefined,
              "&::after": active ? {
                content: '""',
                position: "absolute",
                bottom: "-1px",
                left: 0,
                right: 0,
                // "1px", not 1: in sx a bare 1 on height means 100%.
                height: "1px",
                bgcolor: "background.default"
              } : undefined,
              "&:hover": active ? undefined : { bgcolor: "action.hover", color: "text.primary" },
              "& .lab-tab-close": { opacity: active ? 1 : 0 },
              "&:hover .lab-tab-close, & .lab-tab-close:focus-visible": { opacity: 1 },
              "@media (hover: none)": { "& .lab-tab-close": { opacity: 1 } }
            }}
          >
            <Box
              component="span"
              sx={{
                fontSize: 12,
                fontWeight: active ? 600 : 500,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                flexGrow: 1
              }}
            >
              {tab.title}
              {tab.dirty ? " ●" : ""}
            </Box>
            {tab.subtitle ? (
              <Box
                component="span"
                sx={{
                  fontSize: 10,
                  lineHeight: "14px",
                  px: 0.5,
                  borderRadius: 0.5,
                  border: 1,
                  borderColor: "divider",
                  color: "text.secondary",
                  whiteSpace: "nowrap"
                }}
              >
                {tab.subtitle}
              </Box>
            ) : null}
            {tab.externalUrl ? (
              <Tooltip title="Open in a browser tab">
                <IconButton
                  size="small"
                  aria-label={`Open ${tab.title} in a browser tab`}
                  data-testid={`lab-tab-external-${tab.id}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    window.open(tab.externalUrl, "_blank", "noopener,noreferrer");
                  }}
                  sx={TAB_ICON_SX}
                >
                  <OpenInNewIcon sx={{ fontSize: 14 }} />
                </IconButton>
              </Tooltip>
            ) : null}
            <IconButton
              size="small"
              className="lab-tab-close"
              aria-label={`Close ${tab.title}`}
              data-testid={`lab-tab-close-${tab.id}`}
              onClick={(event) => {
                event.stopPropagation();
                onClose(tab.id);
              }}
              sx={TAB_ICON_SX}
            >
              <CloseIcon sx={{ fontSize: 14 }} />
            </IconButton>
          </Box>
        );
      })}
    </Box>
  );
}
