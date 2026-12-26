import { describe, expect, it } from "vitest";

import { transformDates } from "../date-transformer";

describe("transformDates", () => {
  it("converts server timestamps with an explicit Z to Date", () => {
    const out = transformDates({ created_at: "2024-03-10T09:30:00Z" });
    expect(out.created_at).toBeInstanceOf(Date);
    expect((out.created_at as unknown as Date).toISOString()).toBe(
      "2024-03-10T09:30:00.000Z",
    );
  });

  it("leaves zone-less timestamps as strings", () => {
    const out = transformDates({ started_at: "2024-03-10T09:30:00" });
    expect(out.started_at).toBe("2024-03-10T09:30:00");
  });

  it.each([
    "name",
    "description",
    "note",
    "reference",
    "credit_reference",
    "organization_name",
    "org_name",
    "named",
    "team_plan_organization_name",
  ])("leaves a typed %s that looks like a time as text", (key) => {
    const at = "2024-03-10T09:30:00Z";
    const [item] = transformDates<Record<string, unknown>[]>([
      { [key]: at, created_at: at },
    ]);
    expect(item[key]).toBe(at);
    expect(item.created_at).toBeInstanceOf(Date);
  });

  it("preserves timestamp-shaped schedule and workflow names for display and resume", () => {
    const name = "2025-03-10T09:30:00Z";
    const [schedule] = transformDates([
      { name, agent_name: name, next_run_time: name },
    ]);
    expect(schedule.name).toBe(name);
    expect(schedule.agent_name).toBe(name);
    expect(schedule.next_run_time).toBeInstanceOf(Date);
    expect(JSON.parse(JSON.stringify(schedule)).name).toBe(name);
  });

  it("keeps a schedule's input_credentials as sent so its resume matches", () => {
    const title = "2024-03-10T09:30:00Z";
    const [schedule] = transformDates<Record<string, unknown>[]>([
      {
        input_credentials: {
          api: { id: "cred-1", provider: "github", type: "api_key", title },
        },
        next_run_time: title,
      },
    ]);
    const credentials = schedule.input_credentials as Record<
      string,
      Record<string, unknown>
    >;
    expect(credentials.api.title).toBe(title);
    expect(schedule.next_run_time).toBeInstanceOf(Date);
    expect(
      JSON.parse(JSON.stringify(schedule)).input_credentials.api.title,
    ).toBe(title);
  });

  it("does not touch user graph inputs/outputs", () => {
    const payload = {
      id: "exec-1",
      created_at: "2024-03-10T09:30:00Z",
      inputs: { when: "2024-03-10T09:30:00", at: "2024-03-10T09:30:00Z" },
      outputs: { t: ["2024-03-10T09:30:00Z"] },
      input_data: { when: "2024-03-10T09:30:00Z" },
      output_data: { t: ["2024-03-10T09:30:00Z"] },
      credential_inputs: { c: { expires: "2024-03-10T09:30:00Z" } },
      nodes_input_masks: { n1: { when: "2024-03-10T09:30:00Z" } },
      input_default: { when: "2024-03-10T09:30:00Z" },
      payload: { when: "2024-03-10T09:30:00Z" },
      reviewed_data: { when: "2024-03-10T09:30:00Z" },
      agentInput: { when: "2024-03-10T09:30:00Z" },
    };
    const out = transformDates(payload);

    expect(out.created_at).toBeInstanceOf(Date);
    for (const key of [
      "inputs",
      "outputs",
      "input_data",
      "output_data",
      "credential_inputs",
      "nodes_input_masks",
      "input_default",
      "payload",
      "reviewed_data",
      "agentInput",
    ] as const) {
      expect(JSON.stringify(out[key])).toBe(JSON.stringify(payload[key]));
    }
  });

  it("skips user payloads nested inside lists of executions", () => {
    const out = transformDates([
      {
        started_at: "2024-03-10T09:30:00Z",
        inputs: { d: "2024-03-10T09:30:00Z" },
      },
    ]);
    expect(out[0].started_at).toBeInstanceOf(Date);
    expect(out[0].inputs.d).toBe("2024-03-10T09:30:00Z");
  });
});
