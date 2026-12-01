import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { KanbanLanePage } from "@pstdio/sdk/extensions";
import type { KanbanRendererBoardColumn } from "@pstdio/ui/kanban-renderer";
import { useEffect, useState } from "react";
import type { RegisteredKanbanRendererContribution, WorkbenchCore } from "../../../core";
import { rendererQueryKey } from "../renderer-query-key";
import { RendererReadNotice } from "../renderer-read-notice";
import { useRendererRead } from "../use-renderer-read";

export type LaneRow = KanbanLanePage["rows"][number];
type Lane = NonNullable<RegisteredKanbanRendererContribution["lane"]>;

type LaneContext = Pick<import("@pstdio/sdk/extensions").KanbanLaneQuery, "filter" | "sorts">;
interface BoardLaneProps {
  context: LaneContext;
  onBase(rule?: LaneRow["rule"]): void;
  workbench: WorkbenchCore;
  contribution: RegisteredKanbanRendererContribution;
  ownerKey: string;
  columns: KanbanRendererBoardColumn[];
  eligibleKeys: string[];
  lane: Lane;
  selected?: LaneRow;
  onSelect(row?: LaneRow): void;
}

interface LaneWindow {
  baseRule?: LaneRow["rule"];
  rows: LaneRow[];
  cursors: string[];
  complete: boolean;
  pages: number;
}

export const readLaneWindow = async (
  lane: Lane,
  columnKeys: string[],
  pages: number,
  signal: AbortSignal,
  previous?: LaneWindow,
  context: LaneContext = {},
): Promise<LaneWindow> => {
  if (!columnKeys.length) return { rows: [], cursors: [], complete: true, pages };
  const append = previous && previous.pages + 1 === pages && !previous.complete ? previous : undefined;
  const rows = new Map(append?.rows.map((row) => [row.id, row]));
  const cursors = new Set(append?.cursors);
  let cursor = append?.cursors.at(-1);
  let baseRule = append?.baseRule;
  for (let index = append?.pages ?? 0; index < pages; index++) {
    signal.throwIfAborted();
    const page = await lane.query({ ...context, columnKeys, cursor, limit: 32 }, signal);
    signal.throwIfAborted();
    baseRule = page.baseRule;
    for (const row of page.rows) rows.set(row.id, row);
    if (!page.nextCursor) return { baseRule, rows: [...rows.values()], cursors: [...cursors], complete: true, pages };
    if (cursors.has(page.nextCursor)) throw new Error("Lane provider repeated a page cursor");
    cursor = page.nextCursor;
    cursors.add(cursor);
  }
  return { baseRule, rows: [...rows.values()], cursors: [...cursors], complete: false, pages };
};

export const BoardLane = (props: BoardLaneProps) => {
  const { columns, contribution, selected, lane, onSelect, ownerKey, workbench } = props;
  const { context } = props;
  const keys = columns.map((column) => column.id);
  const scope = rendererQueryKey([contribution.id, lane.extensionId, keys, ownerKey, context]);
  const [pages, setPages] = useState(1);
  const [expanded, setExpanded] = useState<string>();
  const binding = {
    workbench,
    queryEvents: contribution.queryEvents,
    subscribe: contribution.subscribe,
    queryScope: contribution.queryScope,
  };
  const page = useRendererRead<LaneWindow>({
    ...binding,
    ownerKey: `${ownerKey}:lane`,
    sourceId: contribution.id,
    queryKey: scope,
    refreshKey: String(pages),
    load: (signal, _publish, accepted) => readLaneWindow(lane, keys, pages, signal, accepted, context),
  });
  const result = page.value;
  useEffect(() => {
    if (result) props.onBase(result.baseRule);
  }, [result, props.onBase]);
  const current = result?.rows.find((row) => row.id === selected?.id);
  const allKeys = rendererQueryKey(props.eligibleKeys);
  const missing = selected && result && !page.loading && !page.error && !current;
  const eligibility = useRendererRead<boolean>({
    ...binding,
    ownerKey: `${ownerKey}:lane-eligibility`,
    sourceId: contribution.id,
    queryKey: rendererQueryKey([scope, allKeys, selected?.id]),
    enabled: Boolean(missing),
    load: async (signal) => {
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        signal.throwIfAborted();
        const response = await lane.query({ ...context, columnKeys: props.eligibleKeys, limit: 100, cursor }, signal);
        if (response.rows.some((row) => row.id === selected?.id)) return true;
        cursor = response.nextCursor ?? undefined;
        if (cursor && seen.has(cursor)) throw new Error("Lane provider repeated a page cursor");
        if (cursor) seen.add(cursor);
      } while (cursor);
      return false;
    },
  });
  useEffect(() => {
    if (missing && eligibility.value === false && !eligibility.loading && !eligibility.error) onSelect();
  }, [missing, eligibility.value, eligibility.loading, eligibility.error, onSelect]);
  const detail = useRendererRead({
    ...binding,
    ownerKey: `${ownerKey}:lane-detail`,
    sourceId: contribution.id,
    queryKey: rendererQueryKey([scope, expanded, selected?.id]),
    enabled: Boolean(expanded && lane.disclose),
    load: (signal) => lane.disclose!({ ...context, rowId: expanded!, columnKeys: keys }, signal),
  });
  if (page.error) return <RendererReadNotice error={page.error} retry={() => void page.retry()} />;
  if (!result || (!selected && !result.rows.length && result.complete)) return null;
  return (
    <Stack gap="2xs" maxH="35%" overflowY="auto" flexShrink={0} mb="xs" aria-label="Board lane" role="region">
      {selected && (
        <Button
          size="xs"
          alignSelf="start"
          onClick={() => {
            setExpanded(undefined);
            onSelect();
          }}
          aria-label={`Clear ${current?.title ?? selected.title} filter`}
        >
          {current?.title ?? selected.title} ×
        </Button>
      )}
      {result.rows.length > 0 && (
        <HStack align="start" gap="xs">
          {columns.map((column) => (
            <Stack
              key={column.id}
              data-testid={`lane-column-${column.id}`}
              minW="260px"
              flex="1 0 260px"
              gap="2xs"
              px="xs"
              bg="bg.subtle"
              colorPalette={column.color ?? "gray"}
            >
              <Text textStyle="label/S/medium" borderInlineStartWidth="3px" borderColor="colorPalette.solid" ps="xs">
                {column.label}
              </Text>
              {result.rows
                .filter((row) => row.columnKey === column.id)
                .map((row) => (
                  <Box key={row.id}>
                    <HStack gap="2xs">
                      <Button
                        size="xs"
                        minW="0"
                        variant={row.id === selected?.id ? "solid" : "ghost"}
                        aria-pressed={row.id === selected?.id}
                        onClick={() => {
                          setExpanded(undefined);
                          onSelect(row.id === selected?.id ? undefined : row);
                        }}
                      >
                        <Text truncate>{row.title}</Text>
                      </Button>
                      {lane.disclose && (
                        <Button
                          size="xs"
                          variant="ghost"
                          aria-label={`Details for ${row.title}`}
                          aria-expanded={expanded === row.id}
                          onClick={() => setExpanded(expanded === row.id ? undefined : row.id)}
                        >
                          {expanded === row.id ? "▾" : "▸"}
                        </Button>
                      )}
                    </HStack>
                    {expanded === row.id &&
                      (detail.error ? (
                        <Button onClick={() => void detail.retry()}>Retry details</Button>
                      ) : (
                        detail.value?.fields.map((field) => (
                          <Text key={field.label} textStyle="label/S/medium">
                            {field.label} · {field.value}
                          </Text>
                        ))
                      ))}
                  </Box>
                ))}
            </Stack>
          ))}
        </HStack>
      )}
      {!result.complete && (
        <Button size="xs" alignSelf="start" disabled={page.loading} onClick={() => setPages((count) => count + 1)}>
          Load more titles
        </Button>
      )}
    </Stack>
  );
};
