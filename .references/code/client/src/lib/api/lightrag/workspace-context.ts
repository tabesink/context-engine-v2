import { apiRequest } from "@/lib/api/client";
import type { SourceLocator } from "@/lib/api/retrieve";
import type { WorkspaceSourceContext } from "@/types/chat";

export async function fetchWorkspaceSourceContext(
  domainId: string,
  nodeId: string,
): Promise<WorkspaceSourceContext> {
  const params = new URLSearchParams({ node_id: nodeId });
  return apiRequest<WorkspaceSourceContext>(
    `/lightrag/domains/${encodeURIComponent(domainId)}/workspace-context?${params.toString()}`,
  );
}

export function nodeIdFromSourceLocator(locator: SourceLocator): string {
  return locator.workspace_node_id;
}
