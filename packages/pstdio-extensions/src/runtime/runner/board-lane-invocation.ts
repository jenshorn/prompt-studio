import type { CommandInvocation } from "@pstdio/sdk/extensions";
import {
  kanbanLaneDetailsSchema,
  kanbanLaneDisclosureSchema,
  kanbanLanePageSchema,
  kanbanLaneQuerySchema,
} from "pstdio-api-contracts";
import type { ExtensionRuntime } from "../../types/runtime";

export const allowsBoardLaneInvocation = (
  runtime: ExtensionRuntime,
  commandId: string,
  projectId: string,
  invocation: CommandInvocation,
) => {
  if (!runtime.boardLaneCommands?.has(commandId)) return true;
  const { params, resource } = invocation;
  if (
    !("viewId" in params) ||
    !("projectId" in params) ||
    params.projectId !== projectId ||
    (resource?.projectId && resource.projectId !== projectId)
  )
    return false;
  const lane = runtime.boardLanes?.find(
    (item) =>
      item.viewId === params.viewId && (item.queryHandlerId === commandId || item.disclosureHandlerId === commandId),
  );
  if (!lane) return false;
  return (lane.queryHandlerId === commandId ? kanbanLaneQuerySchema : kanbanLaneDisclosureSchema).safeParse(params)
    .success;
};

export const boardLaneResult = (
  runtime: ExtensionRuntime,
  id: string,
  params: CommandInvocation["params"],
  value: unknown,
) => {
  if (!runtime.boardLaneCommands?.has(id)) return value;
  const viewId = "viewId" in params ? params.viewId : undefined;
  const lane = runtime.boardLanes?.find((item) => item.viewId === viewId && item.queryHandlerId === id);
  if (!lane) return kanbanLaneDetailsSchema.parse(value);
  const query = kanbanLaneQuerySchema.parse(params);
  const page = kanbanLanePageSchema.parse(value);
  if (page.rows.length > query.limit || page.rows.some((row) => !query.columnKeys.includes(row.columnKey)))
    throw new Error("Lane returned rows outside the requested page");
  return page;
};
