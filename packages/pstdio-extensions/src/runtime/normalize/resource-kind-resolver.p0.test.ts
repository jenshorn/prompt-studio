import { describe, expect, test } from "bun:test";
import {
  commandRef,
  defineCommand,
  defineExtension,
  defineResourceKind,
  defineView,
  viewDataEvents,
  workbenchResourceKinds,
} from "@pstdio/sdk/extensions";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "./index";

const source = (name: string, definition: LoadedExtensionSource["definition"]): LoadedExtensionSource => ({
  packagePath: `/fake/${name}`,
  sourcePath: `/fake/${name}/extension.ts`,
  sourceKind: "local_path",
  manifest: {
    id: `pstdio.${name}`,
    name,
    version: "1.0.0",
    publisher: "pstdio",
    main: "./extension.ts",
    enginesPstdio: `^${EXTENSION_API_VERSION}`,
  },
  definition,
});

const resolveNote = defineCommand({ id: "resolve-note", title: "Resolve note", async run() {} });

test("a public presentation provider resolves a host kind and rejects ambiguous claims", () => {
  const definition = defineExtension({
    commands: [resolveNote],
    resourcePresentations: [
      {
        resourceKind: workbenchResourceKinds.session,
        resolve: resolveNote.ref,
        refreshEvents: [viewDataEvents.sessionsChanged],
      },
    ],
  });
  const runtime = normalizeExtensionSources([source("notes", definition)]);
  expect(runtime.diagnostics).toEqual([]);
  expect(runtime.resourcePresentations).toEqual([
    {
      extensionId: "pstdio.notes",
      resourceKind: { extensionId: "pstdio", kind: "resource-kind", id: "session" },
      resolveCommand: "pstdio.notes.command.resolve-note",
      refreshEvents: [viewDataEvents.sessionsChanged.id],
    },
  ]);
  const conflict = normalizeExtensionSources([source("notes", definition), source("other", definition)]);
  expect(conflict.resourcePresentations).toEqual([]);
  expect(
    conflict.diagnostics.filter((diagnostic) => diagnostic.code === "extension_resource_presentation_invalid"),
  ).toHaveLength(2);
});

test("resource path handlers keep their prefixes and use owner commands", () => {
  const note = defineResourceKind({
    id: "note",
    paths: [{ prefix: "notes/", resolve: resolveNote.ref }],
  });
  const runtime = normalizeExtensionSources([
    source("notes", defineExtension({ commands: [resolveNote], resourceKinds: [note] })),
  ]);
  expect(runtime.resourceKinds[0]?.paths).toEqual([
    { prefix: "notes/", resolveCommand: "pstdio.notes.command.resolve-note" },
  ]);
  expect(runtime.diagnostics).toEqual([]);
});

test("resource paths cannot run another extension's command", () => {
  const note = defineResourceKind({
    id: "note",
    paths: [{ prefix: "notes/", resolve: commandRef({ extensionId: "pstdio.other", id: "resolve-note" }) }],
  });
  const runtime = normalizeExtensionSources([
    source("notes", defineExtension({ resourceKinds: [note] })),
    source("other", defineExtension({ commands: [resolveNote] })),
  ]);
  expect(runtime.resourceKinds[0]?.paths).toEqual([]);
  expect(runtime.diagnostics).toHaveLength(1);
});

describe("resource kind resolver", () => {
  test("drops a resolver that is not a command of the resource kind's extension", () => {
    const missing = defineResourceKind({ id: "note", resolve: { kind: "command", id: "missing" } });
    const foreign = defineResourceKind({
      id: "recipe",
      resolve: commandRef({ extensionId: "pstdio.other", id: "resolve-note" }),
    });

    const runtime = normalizeExtensionSources([
      source("notes", defineExtension({ resourceKinds: [missing, foreign] })),
      source("other", defineExtension({ commands: [resolveNote] })),
    ]);

    expect(runtime.resourceKinds.map((kind) => kind.resolveCommandId)).toEqual([undefined, undefined]);
    expect(runtime.diagnostics.map((diagnostic) => diagnostic.metadata?.failedReference)).toEqual([
      "pstdio.notes.command.missing",
      "pstdio.other.command.resolve-note",
    ]);
    expect(runtime.diagnostics.every((d) => d.code === "extension_resource_kind_resolver_invalid")).toBe(true);
  });
});

test("keeps an owner batch resolver and rejects a foreign batch resolver", () => {
  const note = defineResourceKind({ id: "note", resolveMany: resolveNote.ref });
  const foreign = defineResourceKind({
    id: "other-note",
    resolveMany: commandRef({ extensionId: "pstdio.other", id: "resolve-note" }),
  });
  const runtime = normalizeExtensionSources([
    source("notes", defineExtension({ commands: [resolveNote], resourceKinds: [note, foreign] })),
    source("other", defineExtension({ commands: [resolveNote] })),
  ]);
  expect(runtime.resourceKinds.map((kind) => kind.resolveManyCommandId)).toEqual([
    "pstdio.notes.command.resolve-note",
    undefined,
  ]);
  expect(runtime.diagnostics).toHaveLength(1);
});

test("qualifies related opening commands and accepts only the defining owner's command", () => {
  const valid = defineResourceKind({ id: "note", relatedOpenings: resolveNote.ref });
  const foreign = defineResourceKind({
    id: "foreign-note",
    relatedOpenings: commandRef({ extensionId: "pstdio.other", id: "resolve-note" }),
  });
  const missing = defineResourceKind({ id: "missing-note", relatedOpenings: { kind: "command", id: "missing" } });
  const runtime = normalizeExtensionSources([
    source("notes", defineExtension({ commands: [resolveNote], resourceKinds: [valid, foreign, missing] })),
    source("other", defineExtension({ commands: [resolveNote] })),
  ]);
  expect(runtime.resourceKinds.map((kind) => kind.relatedOpeningsCommandId)).toEqual([
    "pstdio.notes.command.resolve-note",
    undefined,
    undefined,
  ]);
  expect(runtime.diagnostics.map((entry) => entry.code)).toEqual([
    "extension_resource_kind_resolver_invalid",
    "extension_resource_kind_resolver_invalid",
  ]);
});

test("companion lane handlers require the authorized project and enabled target board", async () => {
  const runs: string[] = [];
  const query = defineCommand({
    id: "rows",
    title: "Rows",
    run: async () => {
      runs.push("rows");
      return {
        rows: [
          { id: "a", title: "Label", columnKey: "open", rule: { attributeId: "parent", condition: "is", value: "a" } },
        ],
        nextCursor: null,
      };
    },
  });
  const disclosure = defineCommand({
    id: "details",
    title: "Details",
    run: async () => {
      runs.push("details");
      return { fields: [] };
    },
  });
  const boards = ["one", "two"].map((id) =>
    defineView({ id, title: id, body: { kind: "kanban", query: async () => ({ rows: [] }) } }),
  );
  const companion = source(
    "labels",
    defineExtension({
      commands: [query, disclosure],
      boardLanes: [
        {
          target: { extensionId: "pstdio.notes", kind: "view", id: "one" },
          query: query.ref,
          disclosure: disclosure.ref,
        },
      ],
    }),
  );
  const isolated = normalizeExtensionSources([companion], [], { isolatedSource: true });
  expect(isolated.diagnostics.filter((item) => item.code === "invalid_board_lane")).toEqual([]);
  expect(isolated.boardLanes).toHaveLength(0);
  expect(normalizeExtensionSources([companion]).diagnostics.some((item) => item.code === "invalid_board_lane")).toBe(
    true,
  );
  const runtime = normalizeExtensionSources([companion, source("notes", defineExtension({ views: boards }))]);
  const { createCommandRunner } = await import("../runner/runner");
  const { makeStorage, stubEnvironment } = await import("../runner/runner.test-fixture");
  const runner = createCommandRunner(runtime, { buildEnvironment: () => stubEnvironment(makeStorage().api) });
  expect(runtime.boardLanes).toHaveLength(1);
  const lane = runtime.boardLanes![0]!;
  for (const commandId of [lane.queryHandlerId, lane.disclosureHandlerId!]) {
    const params = { viewId: lane.viewId, projectId: "p", columnKeys: ["open"], limit: 1, rowId: "a" };
    expect((await runner.execute({ commandId, projectId: "other", params })).ok).toBe(false);
    expect(
      (await runner.execute({ commandId, projectId: "p", params: { ...params, viewId: runtime.views[1]!.id } })).ok,
    ).toBe(false);
    expect((await runner.execute({ commandId, projectId: "p", params })).ok).toBe(true);
  }
  expect(runs).toEqual(["rows", "details"]);
  const wrongColumns = await runner.execute({
    commandId: lane.queryHandlerId,
    projectId: "p",
    params: { viewId: lane.viewId, projectId: "p", columnKeys: ["closed"], limit: 1 },
  });
  expect(wrongColumns.ok).toBe(false);
  for (const boardLanes of [{}, [null]]) {
    const malformed = source("broken", defineExtension({ boardLanes: boardLanes as never }));
    const recovered = normalizeExtensionSources([
      malformed,
      companion,
      source("notes", defineExtension({ views: boards })),
    ]);
    expect(recovered.boardLanes).toHaveLength(1);
    expect(recovered.diagnostics.some((entry) => entry.code === "invalid_board_lane")).toBe(true);
  }
});
