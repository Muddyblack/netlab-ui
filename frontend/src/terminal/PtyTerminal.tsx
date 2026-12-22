import type { Terminal } from "@xterm/xterm";
import { getApiBase } from "../api/endpoint";
import { registerAgentInput } from "../host/agentInput";
import { SocketTerminal, type SocketTerminalProps } from "./SocketTerminal";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Agent CLIs read the backend machine's clipboard, which a browser paste never reaches. So an image pasted or
 * dropped into an agent or normal terminal is saved in the lab's folder by the backend and its path typed in. */
async function sendImage(file: File, sessionId: string, term: Terminal): Promise<void> {
  try {
    const response = await fetch(`${getApiBase()}/api/shell/paste-image?sessionId=${encodeURIComponent(sessionId)}`, {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { detail?: string } | null)?.detail ?? response.statusText);
    const { path } = (await response.json()) as { path: string };
    term.paste(`${path} `);
  } catch (error) {
    term.write(`\r\n\x1b[31m[could not paste the image: ${error instanceof Error ? error.message : error}]\x1b[0m\r\n`);
  }
}

/** Image paste and drop, returning the cleanup. */
function acceptImages(host: HTMLElement, sessionId: string, term: Terminal): () => void {
  const take = (event: Event, files: FileList | null | undefined): boolean => {
    const images = Array.from(files ?? []).filter((file) => IMAGE_TYPES.includes(file.type));
    if (images.length === 0) return false;
    event.preventDefault();
    images.forEach((image) => void sendImage(image, sessionId, term));
    return true;
  };
  const handlePaste = (event: ClipboardEvent) => {
    if (take(event, event.clipboardData?.files)) event.stopPropagation();
  };
  const handleDrop = (event: DragEvent) => void take(event, event.dataTransfer?.files);
  const handleDragOver = (event: DragEvent) => {
    if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
  };
  host.addEventListener("paste", handlePaste, true);
  host.addEventListener("drop", handleDrop);
  host.addEventListener("dragover", handleDragOver);
  return () => {
    host.removeEventListener("paste", handlePaste, true);
    host.removeEventListener("drop", handleDrop);
    host.removeEventListener("dragover", handleDragOver);
  };
}

/** A full-screen terminal program on the backend (an interactive wizard, an AI
 * agent CLI, …) bridged over a PTY/WebSocket the same way node shells are.
 * `path` is the WebSocket route, query string included. */
export function PtyTerminal({ path, title, onClose }: { path: string; title: string; onClose?: () => void }) {
  const connect: SocketTerminalProps["onConnect"] = ({ term, host, send }) => {
    const sessionId = /^\/api\/(assistant\/harness\/|shell\/local)/.test(path)
      ? new URLSearchParams(path.split("?")[1] ?? "").get("sessionId")
      : null;
    if (!sessionId) return () => {};
    const stopImages = acceptImages(host, sessionId, term);
    // The sketch's Generate button types its request into the agent that is running for this lab.
    const unregisterInput = path.startsWith("/api/assistant/harness/")
      ? registerAgentInput(sessionId, (line) => send(new TextEncoder().encode(`${line}\r`)))
      : undefined;
    return () => {
      stopImages();
      unregisterInput?.();
    };
  };
  return <SocketTerminal path={path} title={title} onClose={onClose} onConnect={connect} />;
}
