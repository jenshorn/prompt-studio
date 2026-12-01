import { expect, test } from "bun:test";
import { decodeCursor } from "./extension";

test("an epic continuation carries only its Planner cursor and revision", () => {
  expect(decodeCursor('{"cursor":"next","revision":"r1"}')).toEqual({ cursor: "next", revision: "r1" });
  for (const cursor of ["null", '{"cursor":""}', '{"cursor":"next","revision":"r1","limit":200}']) {
    expect(() => decodeCursor(cursor)).toThrow();
  }
});
