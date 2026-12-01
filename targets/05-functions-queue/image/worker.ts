// The queue worker. Lambda hands it queue messages, one HTTP request at a time.
// It stays inside the request until the research is saved, so the function is not stopped halfway.
import { runResearch } from "./agent/agent";
import { findReport } from "./db/queries";
import type { Job } from "./enqueue";

type Event = { Records: { body: string }[] };

async function work(job: Job) {
  const report = await findReport(job.id);
  // A queue may deliver the same message twice. Finished research is not paid for again.
  if (!report || report.status !== "running") return console.log(`skipped ${job.company}: nothing left to do`);
  await runResearch(job.id, job.company);
  console.log(`researched ${job.company}`);
}

Bun.serve({
  port: 8080,
  // Research takes minutes. Without this the server closes the quiet connection.
  idleTimeout: 0,
  async fetch(request) {
    if (request.method !== "POST") return new Response("ready");
    const event = (await request.json()) as Event;
    for (const record of event.Records) await work(JSON.parse(record.body) as Job);
    return Response.json({ batchItemFailures: [] });
  },
});
