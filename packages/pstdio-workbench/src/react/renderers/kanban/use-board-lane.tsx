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
  context: Pick<import("@pstdio/sdk/extensions").KanbanLaneQuery, "filter" | "sorts">,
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
  const [base, setBase] = useState<{ scope: string; rule?: LaneRow["rule"] }>();
  const laneBase =
    lane && base?.scope === laneScope && base.rule ? { extensionId: lane.extensionId, rule: base.rule } : undefined;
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
          context={context}
          onBase={(rule) =>
            setBase((old) =>
              old?.scope === laneScope && rendererQueryKey(old.rule) === rendererQueryKey(rule)
                ? old
                : { scope: laneScope, rule },
            )
          }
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
  return { renderLane, laneKey, laneSelection, laneBase };
};
