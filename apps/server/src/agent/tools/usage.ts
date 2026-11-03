import { z } from "zod";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { getUsageSummary, readUsageRecords } from "@/utils/media/usage";

const parameters = z.strictObject({
  action: z.enum(["summary", "list"]).describe("summary 返回总览、按集/类型/模型汇总；list 返回最近的逐条记录"),
  episode: z.string().max(64).optional().describe("按集筛选，例如 第001集"),
  mediaType: z.enum(["image", "video", "audio"]).optional().describe("按媒体类型筛选"),
  state: z.enum(["succeeded", "failed", "cancelled"]).optional().describe("按任务状态筛选"),
  limit: z.number().int().min(1).max(100).optional().describe("list 返回的最大条数，默认 30"),
});

export function createUsageTool(cwd: string): ToolDefinition {
  return {
    name: "mediaUsage",
    label: "生成用量",
    description: "查询当前工作区的媒体生成用量与费用估算记录。记录来自每次图像、视频、音频生成任务，费用是供应商报价的估算值，实际扣费以供应商账单为准。不能修改账本。",
    promptSnippet: "需要汇报本集/本项目生成次数、产出文件或成本时，使用 mediaUsage 读取真实记录。",
    promptGuidelines: [
      "涉及预算、成本复盘或“花了多少”的问题时，先查询 mediaUsage，不要凭对话猜测或把余额当作已消费金额。",
      "向用户汇总时说明费用是报价估算，并区分未估价记录；不要伪造缺失的价格。",
      "用户要求按集统计时，先 summary 看分集，再用 list 核对异常或失败记录。",
    ],
    parameters: z.toJSONSchema(parameters, { io: "input", target: "draft-07" }),
    executionMode: "sequential",
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const args = parameters.parse(params);
      if (args.action === "summary") {
        const summary = await getUsageSummary(cwd, 50);
        return { content: [{ type: "text", text: JSON.stringify({ total: summary.total, costs: summary.costs, byEpisode: summary.byEpisode, byMediaType: summary.byMediaType, byModel: summary.byModel }) }], details: summary.total };
      }
      const limit = args.limit ?? 30;
      const records = (await readUsageRecords(cwd, 5000)).filter(record =>
        (args.episode === undefined || record.episode === args.episode)
        && (args.mediaType === undefined || record.mediaType === args.mediaType)
        && (args.state === undefined || record.state === args.state)
      ).slice(0, limit).map(record => ({
        at: new Date(record.at).toISOString(), episode: record.episode, mediaType: record.mediaType,
        providerId: record.providerId, modelId: record.modelId, state: record.state,
        fileCount: record.fileCount, priceText: record.priceText, priceTips: record.priceTips,
        canvasPath: record.canvasPath, nodeId: record.nodeId, error: record.error,
      }));
      return { content: [{ type: "text", text: JSON.stringify({ count: records.length, records }) }], details: { count: records.length } };
    },
  };
}
