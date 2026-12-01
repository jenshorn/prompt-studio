import type { CommandRef } from "@pstdio/sdk/extensions";
import { refreshEventIds } from "../../workbench/metadata/workbench-extension-metadata-normalizers";
import { createDiagnostic } from "../diagnostics";
import type { Accumulator } from "./accumulator";

export const normalizeBoardLanes = (runtime: Accumulator, isolatedSource = false) => {
  const claims = runtime.extensions.flatMap(({ id: extensionId, definition }) => {
    const lanes = definition.boardLanes;
    if (lanes === undefined) return [];
    if (!Array.isArray(lanes) || lanes.some((lane) => !lane || typeof lane !== "object")) {
      runtime.diagnostics.push(
        createDiagnostic({
          extensionId,
          code: "invalid_board_lane",
          message: "boardLanes must be an array of lane declarations.",
        }),
      );
      return [];
    }
    return lanes.map((lane) => ({ extensionId, lane }));
  });
  if (!claims.length) return;
  const commands = new Set<string>();
  runtime.boardLaneCommands = commands;
  runtime.boardLanes = claims.flatMap(({ extensionId, lane }) => {
    const resolve = (ref: CommandRef | undefined) => {
      if (ref?.kind !== "command" || (ref.extensionId && ref.extensionId !== extensionId)) return undefined;
      const command = runtime.commands.find((item) => item.extensionId === extensionId && item.localId === ref.id);
      if (command) commands.add(command.id);
      return command?.id;
    };
    const queryHandlerId = resolve(lane.query);
    const disclosureHandlerId = resolve(lane.disclosure);
    const view = runtime.views.find(
      (item) => item.extensionId === lane.target?.extensionId && item.localId === lane.target?.id,
    );
    const unique =
      claims.filter(
        (item) =>
          item.lane.target?.extensionId === lane.target?.extensionId && item.lane.target?.id === lane.target?.id,
      ).length === 1;
    if (
      lane.target?.kind === "view" &&
      unique &&
      queryHandlerId &&
      (!lane.disclosure || (disclosureHandlerId && disclosureHandlerId !== queryHandlerId))
    ) {
      if (
        isolatedSource &&
        !view &&
        lane.target.extensionId &&
        lane.target.extensionId !== extensionId &&
        lane.target.id
      )
        return [];
      if (view?.contribution.body.kind === "kanban")
        return [
          {
            extensionId,
            viewId: view.id,
            queryHandlerId,
            disclosureHandlerId,
            ...(lane.refreshEvents && { refreshEventIds: refreshEventIds(lane.refreshEvents, extensionId) }),
          },
        ];
    }
    runtime.diagnostics.push(
      createDiagnostic({
        extensionId,
        code: "invalid_board_lane",
        message: "Board lane requires one provider per enabled kanban view and distinct owner commands.",
      }),
    );
    return [];
  });
};
