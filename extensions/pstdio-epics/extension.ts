import {
  type CommandContext,
  commandRef,
  defineCommand,
  defineExtension,
  defineHook,
  eventRef,
  params,
  projectEvents,
  type ViewFilterGroup,
  type ViewSort,
} from "@pstdio/sdk/extensions";

const bindingChanged = eventRef({ extensionId: "pstdio.epics", id: "binding.changed" });
const planner = commandRef.forExtension({ publisher: "pstdio", name: "planner" });
type Binding = { tagId: string; optionId: string };
type Resolution =
  | ({ status: "resolved" } & Binding)
  | { status: "select-tag" | "select-option"; candidates: { id: string; name: string }[] };
const resolveType = planner<{ tagId?: string; optionId?: string }, Resolution>("ticket-tag.resolve-epic-type");
type Scope = { typeTagId: string; epicOptionId: string; columnKeys: string[]; archived: boolean | "all" | "none" };
const rows = planner<
  Scope & { sorts?: ViewSort[]; cursor?: string; limit: number; revision?: string },
  { rows: { id: string; columnKey: string; title: string }[]; nextCursor: string | null; revision: string }
>("query-epic-rows");
const details = planner<
  Scope & { id: string },
  { shorthand: string; type: string; priority: string[]; linkedTicketCount: number } | null
>("read-epic-details");
const tags = planner<
  Record<string, never>,
  { tags: { id: string; type: string; options: { id: string; name: string }[] }[] }
>("ticket-tag.read");

type Context = Pick<CommandContext, "storage" | "commands" | "projectId" | "events">;
async function binding(ctx: Context, choice?: Partial<Binding>): Promise<Binding> {
  const collection = ctx.storage.collection<Binding>("bindings");
  const saved = await collection.read(ctx.projectId);
  if (!choice && saved) return saved.value;
  const result = await ctx.commands.execute(resolveType, { params: choice ?? {} });
  if (!result.ok) throw new Error("Enable a compatible Planner build to resolve the Epic type.");
  const found = result.value;
  if (found.status !== "resolved")
    throw new Error(
      "Choose a binding with pst pstdio.epics bind. Candidates: " +
        found.candidates.map((item) => item.name + " (" + item.id + ")").join(", "),
    );
  const value = { tagId: found.tagId, optionId: found.optionId };
  if (saved?.value.tagId === value.tagId && saved.value.optionId === value.optionId) return value;
  const written = saved
    ? await collection.updateIfUnchanged(ctx.projectId, saved.revision, value)
    : await collection.createIfAbsent(ctx.projectId, value);
  if (!written) return binding(ctx, choice);
  await ctx.events.emit(bindingChanged, {});
  return value;
}
const bind = defineCommand({
  id: "bind",
  title: "Bind the project Epic type",
  cli: true,
  mutating: true,
  params: { tagId: params.text(), optionId: params.text() },
  run: (ctx, input) => binding(ctx, input),
});
const laneParams = {
  projectId: params.text({ required: true }),
  viewId: params.text({ required: true }),
  columnKeys: params.json<string[], { required: true }>({ required: true }),
  filter: params.json<ViewFilterGroup>(),
  sorts: params.json<ViewSort[]>(),
};

// Project the saved filter onto archive state. Ticket-only predicates cannot hide a lane title.
function archiveScope(filter?: ViewFilterGroup): Scope["archived"] {
  const permits = (state: string) =>
    [filter, ...(filter?.groups ?? [])].every((group) => {
      if (!group?.rules.length) return true;
      const matches = group.rules.map((rule) => {
        if (rule.attributeId !== "archived") return true;
        const includes = Array.isArray(rule.value) && rule.value.includes(state);
        if (rule.condition === "is-empty") return false;
        if (rule.condition === "is-not-empty") return true;
        return rule.condition === "is-none-of" ? !includes : includes;
      });
      return group.conjunction === "or" ? matches.some(Boolean) : matches.every(Boolean);
    });
  const active = permits("active"),
    archived = permits("archived");
  if (active && archived) return "all";
  if (!active && !archived) return "none";
  return archived;
}
async function scope(ctx: Context, input: { columnKeys: string[]; filter?: ViewFilterGroup }) {
  const { tagId, optionId } = await binding(ctx);
  return {
    typeTagId: tagId,
    epicOptionId: optionId,
    columnKeys: input.columnKeys,
    archived: archiveScope(input.filter),
  };
}
export function decodeCursor(input: string) {
  const parsed = JSON.parse(input);
  if (
    !parsed ||
    typeof parsed.cursor !== "string" ||
    !parsed.cursor ||
    typeof parsed.revision !== "string" ||
    !parsed.revision ||
    Object.keys(parsed).length !== 2
  )
    throw new Error("Invalid epic lane cursor");
  return { cursor: String(parsed.cursor), revision: String(parsed.revision) };
}
const query = defineCommand({
  id: "lane",
  title: "Read epic titles",
  params: { ...laneParams, limit: params.number({ required: true }), cursor: params.text() },
  async run(ctx, input) {
    const selection = await scope(ctx, input);
    const cursor = input.cursor ? decodeCursor(input.cursor) : undefined;
    const result = await ctx.commands.execute(rows, {
      params: { ...selection, sorts: input.sorts, limit: input.limit, ...cursor },
    });
    if (!result.ok) throw new Error(result.reason);
    const page = result.value;
    return {
      baseRule: {
        attributeId: selection.typeTagId === "default-type" ? "type" : selection.typeTagId,
        condition: "has-none-of",
        value: [selection.epicOptionId],
      },
      rows: page.rows.map((row) => ({ ...row, rule: { attributeId: "parentId", condition: "is", value: row.id } })),
      nextCursor: page.nextCursor ? JSON.stringify({ cursor: page.nextCursor, revision: page.revision }) : null,
    };
  },
});
const disclosure = defineCommand({
  id: "details",
  title: "Read epic details",
  params: { ...laneParams, rowId: params.text({ required: true }) },
  async run(ctx, input) {
    const selected = await scope(ctx, input);
    const [detail, schema] = await Promise.all([
      ctx.commands.execute(details, { params: { ...selected, id: input.rowId } }),
      ctx.commands.execute(tags, { params: {} }),
    ]);
    if (!detail.ok) throw new Error(detail.reason);
    if (!schema.ok) throw new Error(schema.reason);
    const item = detail.value;
    if (!item) return { fields: [] };
    const label = (tag: string, id: string) =>
      schema.value.tags.find((t) => t.id === tag)?.options.find((o) => o.id === id)?.name ?? id;
    return {
      fields: [
        { label: "Ticket", value: item.shorthand },
        { label: "Type", value: label(selected.typeTagId, item.type) },
        { label: "Priority", value: item.priority.map((id) => label("default-priority", id)).join(", ") || "None" },
        { label: "Linked tickets", value: String(item.linkedTicketCount) },
      ],
    };
  },
});
const definition = {
  commands: [bind, query, disclosure],
  hooks: [
    defineHook({
      id: "bind-on-open",
      event: projectEvents.opened,
      async run(ctx) {
        await binding(ctx);
      },
    }),
  ],
  boardLanes: [
    {
      target: { kind: "view", extensionId: "pstdio.planner", id: "tickets" },
      query: query.ref,
      disclosure: disclosure.ref,
      refreshEvents: [bindingChanged],
    },
  ],
} as const;
export default defineExtension<import("@pstdio/sdk/extensions").ExtensionDefinition>(definition);
