import axios from "axios";
import { registerApiLanguage } from "@/lib/i18n";

const client = axios.create({ baseURL: "/api/usage", headers: { "x-toonflow-workspace": "1" } });
registerApiLanguage(client);

export type UsageCost = { unit: string; amount: number; count: number };
export type UsageRecord = {
  version: 1;
  taskId: string;
  at: number;
  cwd: string;
  mediaType: "image" | "video" | "audio";
  providerId: string;
  modelId: string;
  state: "succeeded" | "failed" | "cancelled";
  nodeId?: string;
  canvasPath?: string;
  episode?: string;
  elapsedMs: number;
  fileCount: number;
  priceText?: string;
  priceAmount?: number;
  priceUnit?: string;
  priceTips?: string;
  error?: string;
};
export type UsageSummary = {
  total: { count: number; succeeded: number; failed: number; cancelled: number; files: number; priced: number; unpriced: number };
  costs: UsageCost[];
  byEpisode: { episode: string; count: number; files: number; costs: UsageCost[] }[];
  byMediaType: { mediaType: string; count: number; files: number; costs: UsageCost[] }[];
  byModel: { providerId: string; modelId: string; count: number; files: number; costs: UsageCost[] }[];
  records: UsageRecord[];
};

export async function getUsageSummary(directory: string, limit = 200, signal?: AbortSignal): Promise<UsageSummary> {
  const { data } = await client.get<{ code: number; data: UsageSummary; message?: string }>("/get", {
    params: { directory, limit },
    signal,
  });
  if (data.code !== 200) throw new Error(data.message || "读取生成用量失败");
  return data.data;
}
