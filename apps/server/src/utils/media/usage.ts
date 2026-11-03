import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { lstat, mkdir, readdir, readFile, writeAtomic } from "@toonflow/file";
import type { MediaGenerationRequest } from "@toonflow/tools-scaffold/runtime";
import { z } from "zod";
import conf from "@/utils/conf";
import { getMediaPrice } from "@/utils/media/generation";

const maxRecordSize = 64 * 1024;
const maxRecords = 5000;
const mediaTypeSchema = z.enum(["image", "video", "audio"]);
const stateSchema = z.enum(["succeeded", "failed", "cancelled"]);

// ACT: 账本按工作区哈希分目录，一任务一文件；任务重试或恢复只覆盖同一文件，天然幂等。
const usageSchema = z.strictObject({
  version: z.literal(1),
  taskId: z.uuid(),
  at: z.number().finite().nonnegative(),
  cwd: z.string().min(1).max(4096),
  mediaType: mediaTypeSchema,
  providerId: z.string().min(1).max(128),
  modelId: z.string().trim().min(1).max(256),
  state: stateSchema,
  nodeId: z.string().min(1).max(512).optional(),
  canvasPath: z.string().max(4096).optional(),
  episode: z.string().max(64).optional(),
  elapsedMs: z.number().finite().nonnegative(),
  fileCount: z.number().int().nonnegative(),
  priceText: z.string().max(256).optional(),
  priceAmount: z.number().finite().nonnegative().optional(),
  priceUnit: z.string().max(64).optional(),
  priceTips: z.string().max(1024).optional(),
  spec: z.record(z.string(), z.json()).optional(),
  error: z.string().max(1024).optional(),
});

export type UsageRecord = z.infer<typeof usageSchema>;

export type UsageSummary = {
  total: { count: number; succeeded: number; failed: number; cancelled: number; files: number; priced: number; unpriced: number };
  costs: { unit: string; amount: number; count: number }[];
  byEpisode: { episode: string; count: number; files: number; costs: { unit: string; amount: number }[] }[];
  byMediaType: { mediaType: string; count: number; files: number; costs: { unit: string; amount: number }[] }[];
  byModel: { providerId: string; modelId: string; count: number; files: number; costs: { unit: string; amount: number }[] }[];
  records: UsageRecord[];
};

type UsageInput = {
  cwd: string;
  taskId: string;
  mediaType: "image" | "video" | "audio";
  request: MediaGenerationRequest;
  state: z.infer<typeof stateSchema>;
  elapsedMs: number;
  fileCount: number;
  nodeId?: string;
  canvasPath?: string;
  error?: string;
};

function normalizedDirectory(cwd: string) {
  return process.platform === "win32" ? cwd.toLowerCase() : cwd;
}

function workspaceKey(cwd: string) {
  return createHash("sha256").update(normalizedDirectory(cwd)).digest("hex");
}

export function usageDirectory(cwd: string) {
  return join(dirname(conf.path), "usage", workspaceKey(cwd));
}

function recordPath(cwd: string, taskId: string) {
  z.uuid().parse(taskId);
  return join(usageDirectory(cwd), `task${taskId.replaceAll("-", "").toLowerCase()}.json`);
}

function episodeOf(canvasPath: string | undefined) {
  return canvasPath ? /第\s*\d+\s*集/.exec(canvasPath)?.[0]?.replace(/\s/g, "") : undefined;
}

function specOf(mediaType: "image" | "video" | "audio", request: MediaGenerationRequest) {
  const common = {
    ...(request.duration === undefined ? {} : { duration: request.duration }),
    ...(request.resolution === undefined ? {} : { resolution: request.resolution }),
    ...(request.ratio === undefined ? {} : { ratio: request.ratio }),
    ...(request.size === undefined ? {} : { size: request.size }),
    ...(request.images?.length ? { images: request.images.length } : {}),
    ...(request.videos?.length ? { videos: request.videos.length } : {}),
    ...(request.audios?.length ? { audios: request.audios.length } : {}),
    ...(mediaType === "audio" && request.voice ? { voice: request.voice.slice(0, 64) } : {}),
  };
  return Object.keys(common).length ? common : undefined;
}

function parsePrice(text: string | undefined) {
  if (!text) return {};
  const match = /^\s*([0-9]+(?:\.[0-9]+)?)\s*(.+?)\s*$/.exec(text);
  if (!match) return { priceText: text };
  return { priceText: text, priceAmount: Number(match[1]), priceUnit: match[2].slice(0, 64) };
}

async function writeRecord(record: UsageRecord) {
  const directory = usageDirectory(record.cwd);
  const path = recordPath(record.cwd, record.taskId);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeAtomic(path, JSON.stringify(record), { mode: 0o600 });
}

async function queryPrice(input: UsageInput) {
  // ACT: 只有成功任务补查报价；失败或取消可能未产生费用，不为它们额外调用供应商估价。
  if (input.state !== "succeeded") return null;
  try {
    return await getMediaPrice(input.cwd, input.mediaType, input.request);
  } catch {
    return null;
  }
}

export async function recordMediaUsage(input: UsageInput) {
  const price = await queryPrice(input);
  const record: UsageRecord = usageSchema.parse({
    version: 1,
    taskId: input.taskId,
    at: Date.now(),
    cwd: input.cwd,
    mediaType: input.mediaType,
    providerId: input.request.providerId,
    modelId: input.request.modelId,
    state: input.state,
    nodeId: input.nodeId,
    canvasPath: input.canvasPath,
    episode: episodeOf(input.canvasPath),
    elapsedMs: Math.max(0, Math.round(input.elapsedMs)),
    fileCount: input.fileCount,
    ...parsePrice(price?.price),
    ...(price?.tips ? { priceTips: price.tips.slice(0, 1024) } : {}),
    ...(specOf(input.mediaType, input.request) ? { spec: specOf(input.mediaType, input.request) } : {}),
    ...(input.error ? { error: input.error.slice(0, 1024) } : {}),
  });
  // ACT: 账本失败不影响生成结果，只记录到服务端日志。
  await writeRecord(record).catch(error => console.error("保存生成用量失败", error));
  return record;
}

async function readRecord(path: string): Promise<UsageRecord | undefined> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > maxRecordSize) return undefined;
    return usageSchema.parse(JSON.parse((await readFile(path, "utf8"))));
  } catch {
    return undefined;
  }
}

export async function readUsageRecords(cwd: string, limit = maxRecords) {
  const directory = usageDirectory(cwd);
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const files = entries
    .filter(entry => entry.isFile() && /^task[0-9a-f]{32}\.json$/.test(entry.name))
    .sort((left, right) => right.name.localeCompare(left.name))
    .slice(0, Math.max(1, Math.min(limit, maxRecords)));
  const records = await Promise.all(files.map(entry => readRecord(join(directory, entry.name))));
  return records.filter((record): record is UsageRecord => record !== undefined && normalizedDirectory(record.cwd) === normalizedDirectory(cwd))
    .sort((left, right) => right.at - left.at);
}

function addCost(target: Map<string, { unit: string; amount: number; count: number }>, record: UsageRecord) {
  if (record.priceAmount === undefined || !record.priceUnit) return;
  const current = target.get(record.priceUnit) ?? { unit: record.priceUnit, amount: 0, count: 0 };
  current.amount += record.priceAmount;
  current.count++;
  target.set(record.priceUnit, current);
}

export async function getUsageSummary(cwd: string, limit = 200): Promise<UsageSummary> {
  const records = await readUsageRecords(cwd);
  const costs = new Map<string, { unit: string; amount: number; count: number }>();
  const episodes = new Map<string, { episode: string; count: number; files: number; costs: Map<string, { unit: string; amount: number; count: number }> }>();
  const mediaTypes = new Map<string, { mediaType: string; count: number; files: number; costs: Map<string, { unit: string; amount: number; count: number }> }>();
  const models = new Map<string, { providerId: string; modelId: string; count: number; files: number; costs: Map<string, { unit: string; amount: number; count: number }> }>();
  const total = { count: records.length, succeeded: 0, failed: 0, cancelled: 0, files: 0, priced: 0, unpriced: 0 };
  for (const record of records) {
    total.files += record.fileCount;
    total[record.state]++;
    if (record.priceAmount === undefined) total.unpriced++; else total.priced++;
    addCost(costs, record);
    const episode = record.episode ?? "未分集";
    const episodeEntry = episodes.get(episode) ?? { episode, count: 0, files: 0, costs: new Map() };
    episodeEntry.count++;
    episodeEntry.files += record.fileCount;
    addCost(episodeEntry.costs, record);
    episodes.set(episode, episodeEntry);
    const typeEntry = mediaTypes.get(record.mediaType) ?? { mediaType: record.mediaType, count: 0, files: 0, costs: new Map() };
    typeEntry.count++;
    typeEntry.files += record.fileCount;
    addCost(typeEntry.costs, record);
    mediaTypes.set(record.mediaType, typeEntry);
    const modelKey = `${record.providerId}/${record.modelId}`;
    const modelEntry = models.get(modelKey) ?? { providerId: record.providerId, modelId: record.modelId, count: 0, files: 0, costs: new Map() };
    modelEntry.count++;
    modelEntry.files += record.fileCount;
    addCost(modelEntry.costs, record);
    models.set(modelKey, modelEntry);
  }
  const sortCosts = (map: Map<string, { unit: string; amount: number; count: number }>) => [...map.values()].sort((left, right) => right.amount - left.amount);
  return {
    total,
    costs: sortCosts(costs),
    byEpisode: [...episodes.values()].map(({ costs, ...entry }) => ({ ...entry, costs: sortCosts(costs) }))
      .sort((left, right) => left.episode.localeCompare(right.episode, "zh-CN", { numeric: true })),
    byMediaType: [...mediaTypes.values()].map(({ costs, ...entry }) => ({ ...entry, costs: sortCosts(costs) }))
      .sort((left, right) => right.count - left.count),
    byModel: [...models.values()].map(({ costs, ...entry }) => ({ ...entry, costs: sortCosts(costs) }))
      .sort((left, right) => right.count - left.count),
    records: records.slice(0, Math.max(1, Math.min(limit, maxRecords))),
  };
}
