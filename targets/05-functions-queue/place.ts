// Where the step runs: floci on your laptop, or your AWS account. Only the values here differ.
import { deployTo, need, setting } from "../../scripts/env.ts";
import { output } from "../../scripts/shell.ts";

export const STACK = "dw-functions-queue";

export type Place = {
  cloud: boolean;
  region: string;
  // Where the image lives. On AWS this is your own registry.
  image: string;
  database: string;
  // Settings for the AWS tools. Empty on AWS, so they use your own sign-in.
  tools: Record<string, string>;
};

export function place(): Place {
  if (deployTo() === "local") {
    const region = "us-east-1";
    // floci only reads the region and service from these. Nothing is signed and no real account exists.
    const tools = { AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test", AWS_DEFAULT_REGION: region, AWS_ENDPOINT_URL: "http://localhost:4566", SAM_CLI_TELEMETRY: "0" };
    return { cloud: false, region, image: `000000000000.dkr.ecr.${region}.amazonaws.com/dw-research:1`, database: "postgres://dw:dw@db:5432/dw", tools };
  }
  // AWS_ECR_REPO is such as 123456789012.dkr.ecr.us-east-1.amazonaws.com/dw-research
  return { cloud: true, region: setting("AWS_REGION", "us-east-1"), image: `${need("AWS_ECR_REPO")}:1`, database: need("AWS_DATABASE_URL"), tools: { SAM_CLI_TELEMETRY: "0" } };
}

// The address your AWS stack made.
export async function stackAddress(): Promise<string> {
  const { region, tools } = place();
  const listed = await output(["sam", "list", "stack-outputs", "--stack-name", STACK, "--region", region, "--output", "json"], { env: tools });
  const found = (JSON.parse(listed) as { OutputKey: string; OutputValue: string }[]).find((one) => one.OutputKey === "Address");
  if (!found) throw new Error("The stack has no web address.");
  return found.OutputValue.replace(/\/$/, "");
}
