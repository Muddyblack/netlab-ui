import { useEffect, useId, useRef, useState } from "react";
import { IconButton, Tooltip, Typography } from "@mui/material";
import SyncAltIcon from "@mui/icons-material/SyncAlt";
import { broadcastShellInput, joinShellSync, leaveShellSync, useShellSyncMembers } from "./shellSync";
import { connectShellInput } from "./shellInput";
import { SocketTerminal, type SendBytes } from "./SocketTerminal";

/** A node's shell. With sync on, what is typed goes to every synced shell. */
export function Shell({ node, sessionId, onClose }: { node: string; sessionId: string; onClose?: () => void }) {
  const sendRef = useRef<SendBytes | null>(null);
  const syncId = useId();
  const [synced, setSynced] = useState(false);
  const syncMembers = useShellSyncMembers();

  useEffect(() => {
    if (!synced) return;
    joinShellSync(syncId, node, (bytes) => sendRef.current?.(bytes));
    return () => leaveShellSync(syncId);
  }, [synced, syncId, node]);

  return (
    <SocketTerminal
      path={`/api/node/${encodeURIComponent(node)}/shell?sessionId=${encodeURIComponent(sessionId)}`}
      title={`node connect: ${node}`}
      onClose={onClose}
      sendRef={sendRef}
      // A lab guide can type into this shell.
      onConnect={({ term, send }) => {
        const input = connectShellInput(sessionId, node, send);
        const output = term.onWriteParsed(input.onOutput);
        return () => { output.dispose(); input.close(); };
      }}
      // A synced shell fans its keystrokes out to every synced shell
      // (itself included) instead of only its own socket.
      onInput={(bytes) => broadcastShellInput(syncId, bytes)}
      actions={
        <>
          <Tooltip
            title={synced
              ? `Input is sent to all synced shells (${syncMembers.join(", ")}) — click to stop`
              : "Sync input: type into every shell that has this switched on"}
          >
            <IconButton
              size="small"
              aria-label={synced ? "Stop syncing input" : "Sync input with other shells"}
              aria-pressed={synced}
              onClick={() => setSynced((value) => !value)}
              color={synced ? "warning" : "default"}
              sx={{ width: 24, height: 24 }}
            >
              <SyncAltIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          {synced && (
            <Typography variant="caption" color="warning.main" sx={{ mr: 0.5 }}>
              sync ×{syncMembers.length}
            </Typography>
          )}
        </>
      }
    />
  );
}
