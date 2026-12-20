import { useResumeExpertWorkflowSchedule } from "@/app/api/__generated__/endpoints/experts/experts";
import type { GraphExecutionJobInfo } from "@/app/api/__generated__/models/graphExecutionJobInfo";
import { Button } from "@/components/atoms/Button/Button";
import { Text } from "@/components/atoms/Text/Text";
import { useToast } from "@/components/molecules/Toast/use-toast";
import { invalidateAllScheduleQueries } from "@/services/schedules/invalidate-schedules";
import { useQueryClient } from "@tanstack/react-query";

interface Props {
  expertID: string;
  schedules: GraphExecutionJobInfo[];
}

export function PausedSchedules({ expertID, schedules }: Props) {
  const paused = schedules.filter((job) => job.cron && !job.next_run_time);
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
            expertID={expertID}
            schedule={schedule}
          />
        ))}
      </ul>
    </section>
  );
}

function PausedSchedule({
  expertID,
  schedule,
}: {
  expertID: string;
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
        invalidateAllScheduleQueries(queryClient, schedule.graph_id),
    },
  });

  function resume() {
    mutate({ expertId: expertID, scheduleId: schedule.id });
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
