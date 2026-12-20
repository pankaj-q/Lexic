import { JobReviewClient } from "@/components/JobReviewClient";

export default async function JobPage(context: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await context.params;
  return <JobReviewClient jobId={id} />;
}
