import { relative } from "node:path";
import { z } from "zod";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import u from "@/utils";

const episode = z.string().min(1).max(64).regex(/^[^/\\:*?"<>|]+$/).describe("集名，同时作为交付目录名，例如 第001集");
const parameters = z.strictObject({
  action: z.enum(["read", "build", "save", "render", "exportJianying"]).describe("read 读取时间线；build 按给定视频顺序自动拼接为时间线；save 覆盖保存完整时间线；render 用 FFmpeg 渲染成片；exportJianying 导出实验性剪映草稿"),
  episode,
  sources: z.array(z.string().min(1)).min(1).max(200).optional().describe("build 时按顺序拼接的工作区相对视频路径"),
  timeline: z.json().optional().describe("save 时的完整时间线对象，必须包含 toonflowTimeline: 1"),
  width: z.number().int().min(64).max(4096).optional().describe("build 时的画幅宽度，默认取首个视频"),
  height: z.number().int().min(64).max(4096).optional().describe("build 时的画幅高度，默认取首个视频"),
  fps: z.number().int().min(1).max(120).optional().describe("build 时的帧率，默认 30"),
});

function relativePath(cwd: string, path: string) {
  return relative(cwd, path).split("\\").join("/");
}

export function createTimelineTool(cwd: string): ToolDefinition {
  return {
    name: "timeline",
    label: "剪辑时间线",
    description: "以工作区 交付/<集>/时间线.json 为唯一剪辑依据：读取、自动拼接、编辑保存、渲染成片或导出剪映草稿。时间线包含 clips（视频片段）、audios（配乐/配音）和 subtitles（字幕），成片与剪映草稿都从同一份时间线生成。剪映草稿为实验性导出，需在剪映中实际打开验证。",
    promptSnippet: "需要整集成片、调整节奏字幕或交给剪映继续编辑时，使用 timeline 管理剪辑时间线，而不是临时拼接 FFmpeg 命令。",
    promptGuidelines: [
      "时间线路径只使用工作区相对路径；素材必须已存在于工作区。视频片段的 start/duration/in 单位均为秒。",
      "先 read 或 build 得到时间线，再修改并 save；render 与 exportJianying 只读取已保存的时间线，不会自动补改。",
      "字幕同时写入 交付/<集>/字幕.srt；成片默认不烧录字幕，交由剪映或后续步骤处理。视频片段的原声会自动混入，audios 用于配乐和额外配音。",
      "导出剪映草稿后，把返回的目录复制到剪映草稿根目录再打开，并如实告诉用户兼容性尚未验证。",
    ],
    parameters: z.toJSONSchema(parameters, { io: "input", target: "draft-07" }),
    executionMode: "sequential",
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const args = parameters.parse(params);
      if (args.action === "read") {
        return { content: [{ type: "text", text: JSON.stringify(await u.mediaTimeline.readTimeline(cwd, args.episode)) }], details: { episode: args.episode } };
      }
      if (args.action === "build") {
        if (!args.sources?.length) throw new Error("build 需要提供 sources");
        const timeline = await u.mediaTimeline.buildTimeline(cwd, args.episode, args.sources, { width: args.width, height: args.height, fps: args.fps });
        return { content: [{ type: "text", text: JSON.stringify(timeline) }], details: { episode: args.episode, clips: timeline.clips.length } };
      }
      if (args.action === "save") {
        if (!args.timeline || typeof args.timeline !== "object" || Array.isArray(args.timeline)) throw new Error("save 需要提供时间线对象");
        const timeline = await u.mediaTimeline.saveTimeline(cwd, args.episode, { ...(args.timeline as Record<string, unknown>), episode: args.episode, toonflowTimeline: 1 });
        return { content: [{ type: "text", text: JSON.stringify(timeline) }], details: { episode: args.episode, clips: timeline.clips.length } };
      }
      if (args.action === "render") {
        const result = await u.mediaTimeline.renderTimeline(cwd, args.episode, signal);
        return { content: [{ type: "text", text: JSON.stringify({ video: relativePath(cwd, result.video), ...(result.subtitles ? { subtitles: relativePath(cwd, result.subtitles) } : {}), duration: result.duration }) }], details: { video: relativePath(cwd, result.video), duration: result.duration } };
      }
      const result = await u.mediaTimeline.exportJianyingDraft(cwd, args.episode, signal);
      return {
        content: [{ type: "text", text: JSON.stringify({ directory: relativePath(cwd, result.directory), materials: result.materials, note: "草稿兼容性尚未在剪映中验证。请将该目录复制到剪映草稿根目录后打开；若剪映未识别，请改用成片 mp4。" }) }],
        details: { directory: relativePath(cwd, result.directory), materials: result.materials },
      };
    },
  };
}
