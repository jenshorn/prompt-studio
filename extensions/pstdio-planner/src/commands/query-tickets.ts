import type { KanbanRendererQueryParams } from "@pstdio/sdk/extensions";
import { defineCommand, params } from "@pstdio/sdk/extensions";
import { queryTicketPage, type TicketBoardQuery } from "../data/query-ticket-page";
import { readTicketBoardFields } from "../data/ticket-board-fields";

export const queryTickets = queryTicketPage;

const rendererScope = (input: TicketBoardQuery) => {
  const base = input.laneBase;
  if (base?.extensionId !== "pstdio.epics" || base.rule.condition !== "has-none-of") return input;
  const [typeOptionId] = Array.isArray(base.rule.value) ? base.rule.value : [];
  if (!typeOptionId) return input;
  const typeTagId = base.rule.attributeId === "type" ? "default-type" : base.rule.attributeId;
  const selectedEpicId = input.laneSelection?.extensionId === base.extensionId ? input.laneSelection.rowId : undefined;
  return { ...input, epicLane: { typeTagId, typeOptionId, selectedEpicId } };
};

export const queryTicketRenderer = async (
  ctx: Parameters<typeof queryTicketPage>[0],
  input: TicketBoardQuery & { fieldsOnly?: true },
) =>
  input.fieldsOnly
    ? readTicketBoardFields(ctx)
    : queryTickets(ctx, rendererScope(input), undefined, input.page?.limit === 0);

export const queryTicketsCommand = defineCommand({
  id: "query-tickets",
  title: "Query tickets",
  params: {
    epicLane: params.json<NonNullable<TicketBoardQuery["epicLane"]>>(),
    filter: params.json<KanbanRendererQueryParams["filter"]>(),
    sorts: params.json<KanbanRendererQueryParams["sorts"]>(),
    page: params.json<KanbanRendererQueryParams["page"]>(),
    settings: params.json<KanbanRendererQueryParams["settings"]>(),
  },
  run: (ctx, input) => queryTickets(ctx, input, ctx.signal),
});
