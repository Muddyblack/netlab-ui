import { useTopoViewerStore } from "@containerlab/clab-ui";
import type { ClabUiTopoViewerHost } from "@containerlab/clab-ui/host";

import { nodeDevice } from "../embed/buildEmbed";
import { openLabFile } from "../host/fileOpenStore";
import { GuideCheckBlock } from "./GuideCheckBlock";
import { guideFileName, guideTemplate } from "./guideTemplate";

/** The path of the open lab's guide file, for a topology at `topologyPath`. */
export function guidePath(topologyPath: string): string | undefined {
  const slash = topologyPath.lastIndexOf("/") + 1;
  const name = guideFileName(topologyPath.slice(slash));
  return name && topologyPath.slice(0, slash) + name;
}

/** What clab-ui's Guide tab asks its host (patch 004): netlab's file names, a
 * starter guide, and the ```check block that runs `netlab validate`. */
export function createLabGuideHost(getSessionId: () => string | null, getTopologyPath: () => string | undefined): NonNullable<ClabUiTopoViewerHost["labGuide"]> {
  return {
    fileNameFor: guideFileName,
    template: (labName, nodes) => guideTemplate(
      labName,
      nodes.map(({ name, data }) => ({ name, kind: nodeDevice(data) })),
      useTopoViewerStore.getState().yamlContent,
    ),
    onCreated() {
      const path = guidePath(getTopologyPath() ?? "");
      if (path) openLabFile(path);
    },
    renderBlock(block, { ticked, setTicked }) {
      if (block.lang !== "check") return null;
      return <GuideCheckBlock code={block.code} sessionId={getSessionId()} passed={ticked} setPassed={setTicked} />;
    },
  };
}
