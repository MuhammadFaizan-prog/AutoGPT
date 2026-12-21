import {
  getGetExpertQueryKey,
  useResumeExpertWorkflowSchedule,
} from "@/app/api/__generated__/endpoints/experts/experts";
import type { Expert } from "@/app/api/__generated__/models/expert";
import type { GraphExecutionJobInfo } from "@/app/api/__generated__/models/graphExecutionJobInfo";
import { Button } from "@/components/atoms/Button/Button";
import { Text } from "@/components/atoms/Text/Text";
import { useToast } from "@/components/molecules/Toast/use-toast";
import { invalidateAllScheduleQueries } from "@/services/schedules/invalidate-schedules";
import { useQueryClient } from "@tanstack/react-query";

interface Props {
  expert: Expert;
  schedules: GraphExecutionJobInfo[];
}

export function PausedSchedules({ expert, schedules }: Props) {
  const installed = new Set(
    expert.workflows.map((workflow) => workflow.graph_id),
  );
  const paused = schedules.filter(
    (job) =>
      job.cron &&
      !job.next_run_time &&
      job.expert_id === expert.id &&
      installed.has(job.graph_id),
  );
  if (!paused.length) return null;

  return (
    <section className="space-y-2 rounded-lg bg-warning-surface px-4 py-3 ring-1 ring-warning-border ring-inset">
      <Text as="h2" variant="body-md" weight="medium" tone="warning">
        Paused schedules
      </Text>
      <ul aria-label="Paused schedules" className="space-y-2">
        {paused.map((schedule) => (
          <PausedSchedule
            key={schedule.id}
            expertID={expert.id}
            workflowID={
              expert.workflows.find(
                (workflow) => workflow.graph_id === schedule.graph_id,
              )?.id
            }
            schedule={schedule}
          />
        ))}
      </ul>
    </section>
  );
}

function PausedSchedule({
  expertID,
  workflowID,
  schedule,
}: {
  expertID: string;
  workflowID: string | undefined;
  schedule: GraphExecutionJobInfo;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const name = schedule.name || schedule.agent_name || "Untitled schedule";
  const { mutate, isPending } = useResumeExpertWorkflowSchedule({
    mutation: {
      onError: () => {
        toast({
          title: `Could not resume ${name}`,
          description: "Please try again.",
          variant: "destructive",
        });
      },
      onSettled: () =>
        Promise.all([
          invalidateAllScheduleQueries(queryClient, schedule.graph_id),
          queryClient.invalidateQueries({
            queryKey: getGetExpertQueryKey(expertID),
          }),
        ]),
    },
  });

  function resume() {
    if (!workflowID) return;
    mutate({
      expertId: expertID,
      scheduleId: schedule.id,
      params: { workflow_id: workflowID },
      data: schedule,
    });
  }

  return (
    <li className="flex items-center justify-between gap-3">
      <Text variant="small" className="min-w-0 break-words">
        {name}
      </Text>
      <Button
        variant="secondary"
        size="small"
        className="shrink-0"
        aria-label={`Resume ${name}`}
        loading={isPending}
        onClick={resume}
      >
        Resume
      </Button>
    </li>
  );
}
