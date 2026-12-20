import { useGetV1ListExecutionSchedulesForAUser } from "@/app/api/__generated__/endpoints/schedules/schedules";
import { getGetV1ListExecutionSchedulesForAUserMockHandler } from "@/app/api/__generated__/endpoints/schedules/schedules.msw";
import type { GraphExecutionJobInfo } from "@/app/api/__generated__/models/graphExecutionJobInfo";
import { okData } from "@/app/api/helpers";
import { server } from "@/mocks/mock-server";
import { render, screen, waitFor } from "@/tests/integrations/test-utils";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { PausedSchedules } from "../PausedSchedules";

const morning: GraphExecutionJobInfo = {
  id: "morning",
  name: "Morning report",
  graph_id: "graph-1",
  graph_version: 1,
  user_id: "owner",
  expert_id: "expert-1",
  input_data: {},
  cron: "0 9 * * *",
  next_run_time: "",
};
const running = { ...morning, next_run_time: "2099-01-01T09:00:00Z" };
const weekly = { ...morning, id: "weekly", name: "Weekly digest" };
const resumePath =
  "/api/proxy/api/experts/:expertId/schedules/:scheduleId/resume";

function ScheduleList() {
  const { data } = useGetV1ListExecutionSchedulesForAUser();
  return <PausedSchedules expertID="expert-1" schedules={okData(data) ?? []} />;
}

test("only paused recurring workflows get a resume action", () => {
  const { rerender } = render(
    <PausedSchedules expertID="expert-1" schedules={[]} />,
  );
  expect(screen.queryByRole("list")).toBeNull();
  rerender(
    <PausedSchedules
      expertID="expert-1"
      schedules={[running, { ...weekly, cron: "" }]}
    />,
  );
  expect(screen.queryByRole("list")).toBeNull();
});

test("resuming a named schedule refreshes the list and leaves the other one paused", async () => {
  const user = userEvent.setup();
  const requests: string[] = [];
  server.use(
    getGetV1ListExecutionSchedulesForAUserMockHandler([morning, weekly]),
    http.post(resumePath, ({ params }) => {
      requests.push(`${params.expertId}/${params.scheduleId}`);
      server.use(
        getGetV1ListExecutionSchedulesForAUserMockHandler([running, weekly]),
      );
      return new HttpResponse(null, { status: 204 });
    }),
  );
  render(<ScheduleList />);
  const button = await screen.findByRole("button", {
    name: "Resume Morning report",
  });
  expect(screen.getByText("Weekly digest")).toBeDefined();
  expect(requests).toEqual([]);
  await user.click(button);
  await waitFor(() => expect(screen.queryByText("Morning report")).toBeNull());
  expect(requests).toEqual(["expert-1/morning"]);
  expect(
    screen.getByRole("button", { name: "Resume Weekly digest" }),
  ).toBeDefined();
});

test("a failed resume keeps the choice available for a retry", async () => {
  const user = userEvent.setup();
  let attempts = 0;
  server.use(
    http.post(resumePath, () => {
      attempts++;
      return HttpResponse.json(
        { detail: "Schedule is paused" },
        { status: 409 },
      );
    }),
  );
  render(<PausedSchedules expertID="expert-1" schedules={[morning]} />);
  const button = screen.getByRole("button", { name: "Resume Morning report" });
  await user.click(button);
  await waitFor(() => {
    expect(attempts).toBe(1);
    expect(button).toHaveProperty("disabled", false);
  });
  await user.click(button);
  await waitFor(() => expect(attempts).toBe(2));
});
