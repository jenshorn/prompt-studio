import { Box, Button, HStack, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { KanbanLanePage } from "@pstdio/sdk/extensions";
import { useKanbanRendererStore } from "@pstdio/ui/kanban-renderer";
import { useState } from "react";
import { createWorkbench, getWorkbenchRenderers } from "../../../core";
import { WorkbenchThemeProvider } from "../../theme/workbench-theme-provider";
import { WorkbenchKanbanView } from "./kanban-view";
import { resolveKanbanRendererStorageKey } from "./kanban-view-storage";

const placement = { instanceId: "sample-lane", panelId: "sample-lane", closable: false };
const storage = resolveKanbanRendererStorageKey("sample-lane", placement);
const titles: KanbanLanePage["rows"] = ["Alpha", "Bravo", "Charlie"].map((title, index) => ({
  id: title,
  title,
  columnKey: index === 1 ? "active" : "todo",
  rule: { attributeId: "parent", condition: "is", value: title },
}));
const sample = () => {
  const workbench = createWorkbench();
  const renderers = getWorkbenchRenderers(workbench);
  let eligibleTitles = [...titles];
  const listeners = new Set<() => void>();
  const publish = () => {
    for (const listener of listeners) listener();
  };
  let release: (() => void) | undefined;
  renderers.registerKanbanRenderer({
    id: "sample-lane",
    title: "Tickets",
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    attributes: [
      {
        id: "status",
        label: "Status",
        groupable: true,
        type: {
          kind: "enum",
          options: [
            { value: "todo", label: "Todo", color: "gray" },
            { value: "active", label: "In progress", color: "blue" },
            { value: "done", label: "Done", color: "green" },
          ],
        },
      },
      { id: "priority", label: "Priority", filterable: true, type: { kind: "string" } },
    ],
    defaultSettings: { viewMode: "board", columnGrouping: "status", rowGrouping: "none", displayProperties: [] },
    lane: {
      extensionId: "sample.epics",
      query: async ({ cursor, columnKeys, limit }) => {
        const eligible = eligibleTitles.filter((row) => columnKeys.includes(row.columnKey));
        const start = Number(cursor ?? 0);
        const end = start + Math.min(limit, 2);
        return { rows: eligible.slice(start, end), nextCursor: end < eligible.length ? String(end) : null };
      },
      disclose: async ({ rowId }) => ({
        fields: [
          { label: "Shorthand", value: `${rowId.slice(0, 1)}-1` },
          { label: "Type", value: "Epic" },
          { label: "Priority", value: "High" },
          { label: "Linked tickets", value: "1" },
        ],
      }),
    },
    executeQuery: async ({ laneSelection }) => {
      if (laneSelection?.rowId === "Alpha")
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      return titles
        .filter((row) => !laneSelection || row.id === laneSelection.rowId)
        .map((row) => ({
          id: `${row.id}-child`,
          title: `${row.title} child`,
          attributes: { status: row.columnKey, priority: row.id === "Bravo" ? "high" : "low" },
        }));
    },
  });
  return {
    workbench,
    move: () => {
      eligibleTitles = [...eligibleTitles.filter((row) => row.id !== "Bravo"), { ...titles[1], columnKey: "done" }];
      publish();
    },
    remove: () => {
      eligibleTitles = eligibleTitles.filter((row) => row.id !== "Bravo");
      publish();
    },
    contribution: renderers.getKanbanRenderer("sample-lane")!,
    release: () => release?.(),
  };
};

const SampleLane = () => {
  const [fixture] = useState(sample);
  const [open, setOpen] = useState(true);
  const setFilter = useKanbanRendererStore(storage, (state) => state.setFilter, {
    settings: fixture.contribution.defaultSettings,
  });
  return (
    <WorkbenchThemeProvider>
      <Stack width="480px" height="500px">
        <HStack>
          <Button onClick={fixture.release}>Finish Alpha</Button>
          <Button
            onClick={() =>
              setFilter({ conjunction: "and", rules: [{ attributeId: "priority", condition: "is", value: "high" }] })
            }
          >
            High priority
          </Button>
          <Button onClick={() => setOpen(!open)}>{open ? "Close board" : "Open board"}</Button>
        </HStack>
        <HStack>
          <Button onClick={fixture.move}>Move Bravo</Button>
          <Button onClick={fixture.remove}>Remove Bravo</Button>
        </HStack>
        <Box minH="0" flex="1">
          {open && <WorkbenchKanbanView {...fixture} placement={placement} />}
        </Box>
      </Stack>
    </WorkbenchThemeProvider>
  );
};
export default { title: "Product/Workbench/Views/Kanban/Compact lane" } satisfies CanvasMeta;
export const InlineRows: CanvasFrame = { id: "kanban-compact-lane--inline-rows", render: () => <SampleLane /> };
