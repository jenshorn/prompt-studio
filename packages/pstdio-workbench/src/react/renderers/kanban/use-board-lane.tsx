import { type KanbanRendererProps, useKanbanRendererStore } from "@pstdio/ui/kanban-renderer";
import { useEffect, useState } from "react";
import type { KanbanRendererSettings, RegisteredKanbanRendererContribution, WorkbenchCore } from "../../../core";
import { rendererQueryKey } from "../renderer-query-key";
import { BoardLane, type LaneRow } from "./board-lane";

export const useBoardLane = (
  workbench: WorkbenchCore,
  ownerKey: string,
  storageKey: string,
  resource: string | undefined,
  settings: KanbanRendererSettings,
  plannerTickets: boolean,
  contribution: RegisteredKanbanRendererContribution,
) => {
  const activeView = useKanbanRendererStore(storageKey, (state) => state.activeViewId);
  const lane =
    settings.viewMode === "board" && (!plannerTickets || settings.columnGrouping === "status")
      ? contribution.lane
      : undefined;
  const laneScope = rendererQueryKey([
    ownerKey,
    storageKey,
    resource,
    activeView,
    lane?.extensionId,
    settings.columnGrouping,
  ]);
  const [picked, setPicked] = useState<{ scope: string; row: LaneRow }>();
  const selected = picked?.scope === laneScope ? picked.row : undefined;
  useEffect(() => {
    return () => setPicked((value) => (value?.scope === laneScope ? undefined : value));
  }, [laneScope]);
  const laneSelection =
    lane && selected ? { extensionId: lane.extensionId, rowId: selected.id, rule: selected.rule } : undefined;
  const renderLane: KanbanRendererProps["renderLane"] = lane
    ? (columns, eligibleKeys) => (
        <BoardLane
          key={laneScope}
          columns={columns}
          eligibleKeys={eligibleKeys}
          lane={lane}
          selected={selected}
          onSelect={(row) => setPicked(row ? { scope: laneScope, row } : undefined)}
          workbench={workbench}
          ownerKey={ownerKey}
          contribution={contribution}
        />
      )
    : undefined;
  const laneKey = lane ? rendererQueryKey([laneScope, laneSelection]) : undefined;
  return { renderLane, laneKey, laneSelection };
};
