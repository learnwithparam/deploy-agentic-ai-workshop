// Puts one message on the queue for each company. The worker function picks them up.
import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";

export type Job = { id: string; company: string };

const queue = new SQSClient({});

export async function enqueue(jobs: Job[]) {
  const url = process.env.JOBS_QUEUE_URL;
  if (!url) throw new Error("JOBS_QUEUE_URL is not set.");
  await Promise.all(jobs.map((job) => queue.send(new SendMessageCommand({ QueueUrl: url, MessageBody: JSON.stringify(job) }))));
}
