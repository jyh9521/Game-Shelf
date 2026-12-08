import { z } from "zod";
export const steamIdSchema = z.string().regex(/^[1-9][0-9]{16}$/);
export const appidSchema = z.number().int().min(1).max(0xffffffff);
const importChoice = z
  .object({ appid: appidSchema, gameId: z.string().min(1).max(100).nullable() })
  .strict();
const timeChoice = z
  .object({ appid: appidSchema, acceptDecrease: z.boolean().default(false) })
  .strict();
const confirmation = { token: z.string().regex(/^[a-f0-9]{64}$/), confirmed: z.literal(true) };
const distinct = ({ choices }: { choices: { appid: number }[] }) =>
  new Set(choices.map((c) => c.appid)).size === choices.length;
export const steamImportInput = z
  .object({ ...confirmation, choices: z.array(importChoice).min(1).max(100) })
  .strict()
  .refine(distinct, "AppID 重复");
export const steamTimeInput = z
  .object({ ...confirmation, choices: z.array(timeChoice).min(1).max(100) })
  .strict()
  .refine(distinct, "AppID 重复");
export const steamRetryInput = z
  .object({ retryId: z.string().min(1).max(100).optional() })
  .strict();
export type ImportChoice = z.infer<typeof importChoice>;
export type TimeChoice = z.infer<typeof timeChoice>;
export const steamLinkRecord = z
  .object({
    id: z.string().min(1).max(100),
    steamId: steamIdSchema,
    appid: appidSchema,
    gameId: z.string().min(1).max(100),
    libraryItemId: z.string().min(1).max(100),
    createdAt: z.iso.datetime(),
  })
  .strict();
export const sourceSeconds = (minutes: number | null) =>
  minutes !== null && Number.isInteger(minutes) && minutes >= 0 && minutes * 60 <= 2147483647
    ? minutes * 60
    : null;

export const steamIgnoreRecord = z
  .object({
    id: z.string().min(1).max(100),
    steamId: steamIdSchema,
    appid: appidSchema,
    title: z.string().max(500),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type SteamIgnoreRecord = z.infer<typeof steamIgnoreRecord>;
export type SteamSnapshot = {
  id: string;
  gameId: string;
  appid: number;
  libraryItemId: string;
  sourceTotalSeconds: number | null;
  manualTotalOverride: number | null;
  manualExtraSeconds: number;
};
export type BatchKind = "import" | "playtime";
export type BatchItem = {
  appid: number;
  title: string;
  gameId: string | null;
  outcome: "created" | "updated" | "skipped" | "failed" | "rolledBack";
  before?: number | null;
  after?: number;
};
export type BatchReport = {
  id: string;
  steamId: string;
  kind: BatchKind;
  succeeded: boolean;
  error: string;
  startedAt: string;
  finishedAt: string;
  items: BatchItem[];
};
export type RetryPlan = {
  kind: BatchKind;
  items: { appid: number; gameId: string | null; targetTitle: string | null }[];
};
