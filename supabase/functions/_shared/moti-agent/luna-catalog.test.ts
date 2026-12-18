// deno-lint-ignore-file no-import-prefix -- same cached assertion helpers as MCP
import {
  assert,
  assertEquals,
  assertThrows,
} from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { allTools } from "../../mcp/tools/index.ts";
import { courseOperation, type Draft, selectProposal } from "./proposal.ts";

const id = "11111111-2222-4333-8444-555555555555";
for (const role of ["COACH", "CLUB"] as const) {
  Deno.test(
    role + " explicit save_course selection matches both real MCP schemas",
    () => {
      const create: Draft = {
        tool: "save_course",
        args: {
          intent: "create",
          name: "Înot",
          sportId: id,
          locationId: id,
          ...(role === "CLUB" ? { coachId: id } : {}),
          currency: "RON",
          pricePerSession: 5000,
          schedule: [{ weekday: 2, start: "18:00", end: "19:00" }],
          heroFileId: id,
        },
      };
      const edit: Draft = {
        tool: "save_course",
        args: { intent: "update", id, name: "Înot nou" },
      };
      const plan = { drafts: [create, edit] };
      for (
        const [index, name] of ["create_course", "update_course"].entries()
      ) {
        const selected = selectProposal(plan, index);
        const route = courseOperation(selected);
        assertEquals(route, name);
        const tool = allTools.find((t) => t.name === route);
        assert(tool && tool.kind === "write" && tool.roles.includes(role));
        const { intent, heroFileId, ...args } = selected.args;
        assertEquals(intent, index === 0 ? "create" : "update");
        // Simulate the catalog's local file resolution. No fetch or tool invocation.
        const parsed = tool.input.strict().parse(
          heroFileId ? { ...args, heroImageUrl: "motion:" + heroFileId } : args,
        );
        assertEquals(parsed.id, index === 0 ? undefined : id);
      }
      for (
        const args of [
          { intent: "update" },
          { ...create.args, intent: "update" },
          { ...create.args, id },
          { ...create.args, intent: undefined },
          { intent: "update", id: "" },
          { intent: "create" },
        ]
      ) {
        assertThrows(() => courseOperation({ tool: "save_course", args }));
      }
    },
  );
}
