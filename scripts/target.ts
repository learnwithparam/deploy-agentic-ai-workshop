// What every deployment step must provide.
import type { Where } from "./env.ts";

// naive is true when you run with NAIVE=1: the first, broken way to deploy.
export type Context = { where: Where; naive: boolean; dir: string; work: string };

export type Measurement = {
  deploySeconds?: number;
  coldStartMs?: number;
  p50Ms?: number;
  p95Ms?: number;
  idleMemoryMb?: number;
  imageSizeMb?: number;
  notes: string[];
};

export type Target = {
  name: string;
  folder: string;
  apps: string[];
  cloud: boolean;
  up(context: Context): Promise<void>;
  verify(context: Context): Promise<void>;
  measure(context: Context): Promise<Measurement>;
  down(context: Context): Promise<void>;
  // Pages worth a screenshot while the step is up.
  // signedIn is a browser state file, for a page that needs a signed-in person.
  // config is a browser settings file, for a page the browser cannot open as it is.
  shots?(context: Context): Promise<{ name: string; url: string; config?: string; signedIn?: string }[]>;
};

export const STEPS = ["edge", "paas", "vps", "serverless-container", "functions-queue", "azure", "kubernetes"] as const;
export type StepName = (typeof STEPS)[number];

export const FOLDERS: Record<StepName, string> = {
  edge: "01-edge",
  paas: "02-paas",
  vps: "03-vps",
  "serverless-container": "04-serverless-container",
  "functions-queue": "05-functions-queue",
  azure: "06-azure",
  kubernetes: "07-kubernetes",
};
