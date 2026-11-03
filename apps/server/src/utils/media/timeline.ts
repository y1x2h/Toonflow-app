import { randomUUID } from "node:crypto";
import { basename, join } from "node:path";
import { mkdir, readFile } from "@toonflow/file";
import { z } from "zod";
import { createWorkspaceFfmpeg } from "@/utils/ffmpeg";
import { copyWorkspaceFile, resolveWorkspacePath, writeWorkspaceFile } from "@/utils/workspace/files";

const nameSchema = z.string().min(1).max(64).regex(/^[^/\\:*?"<>|]+$/, "名称不能包含路径分隔符或非法字符");
const clipSchema = z.strictObject({
  src: z.string().min(1).max(4096),
  start: z.number().finite().nonnegative(),
  duration: z.number().finite().positive(),
  in: z.number().finite().nonnegative().optional(),
});
const audioSchema = z.strictObject({
  src: z.string().min(1).max(4096),
  start: z.number().finite().nonnegative(),
  duration: z.number().finite().positive(),
  in: z.number().finite().nonnegative().optional(),
  volume: z.number().finite().min(0).max(4).optional(),
});
const subtitleSchema = z.strictObject({
  start: z.number().finite().nonnegative(),
  duration: z.number().finite().positive(),
  text: z.string().min(1).max(2000),
});

export const timelineSchema = z.strictObject({
  toonflowTimeline: z.literal(1),
  episode: nameSchema,
  width: z.number().int().min(64).max(4096),
  height: z.number().int().min(64).max(4096),
  fps: z.number().int().min(1).max(120),
  clips: z.array(clipSchema).min(1),
  audios: z.array(audioSchema).optional(),
  subtitles: z.array(subtitleSchema).optional(),
});

export type ToonflowTimeline = z.infer<typeof timelineSchema>;
export type TimelineClip = ToonflowTimeline["clips"][number];
export type TimelineAudio = NonNullable<ToonflowTimeline["audios"]>[number];
export type TimelineSubtitle = NonNullable<ToonflowTimeline["subtitles"]>[number];
type ProbeInfo = { duration: number; width?: number; height?: number; hasAudio: boolean };

export function timelineDirectory(cwd: string, episode: string) {
  nameSchema.parse(episode);
  return join(cwd, "交付", episode);
}

export async function buildTimeline(cwd: string, episode: string, sources: string[], options: { width?: number; height?: number; fps?: number } = {}) {
  const ffmpeg = await createWorkspaceFfmpeg(cwd);
  const files = await Promise.all(sources.map(source => resolveClipSource(cwd, source)));
  const infos = await Promise.all(files.map(file => probe(ffmpeg, file)));
  const first = infos[0];
  let start = 0;
  const clips = sources.map((src, index) => {
    const duration = Math.round(infos[index].duration * 1000) / 1000;
    const clip = { src, start: Math.round(start * 1000) / 1000, duration };
    start += duration;
    return clip;
  });
  return saveTimeline(cwd, episode, {
    toonflowTimeline: 1, episode,
    width: options.width ?? first.width ?? 1080,
    height: options.height ?? first.height ?? 1920,
    fps: options.fps ?? 30,
    clips,
  });
}

export async function readTimeline(cwd: string, episode: string) {
  const { path } = await resolveWorkspacePath(cwd, `交付/${episode}/时间线.json`);
  const content = await readFile(path, "utf8");
  return normalizeTimeline(timelineSchema.parse(JSON.parse(content)));
}

function normalizeTimeline(timeline: ToonflowTimeline): ToonflowTimeline {
  const clips = [...timeline.clips].sort((left, right) => left.start - right.start);
  for (let index = 1; index < clips.length; index++) {
    if (clips[index].start < clips[index - 1].start + clips[index - 1].duration) throw new Error(`视频片段 ${index} 与前一片段时间重叠`);
  }
  return {
    ...timeline, clips,
    audios: timeline.audios?.length ? [...timeline.audios].sort((left, right) => left.start - right.start) : undefined,
    subtitles: timeline.subtitles?.length ? [...timeline.subtitles].sort((left, right) => left.start - right.start) : undefined,
  };
}

export async function saveTimeline(cwd: string, episode: string, input: unknown) {
  const timeline = timelineSchema.parse(input);
  if (timeline.episode !== episode) throw new Error(`时间线 episode 必须与请求的 ${episode} 一致`);
  const normalized = normalizeTimeline(timeline);
  await mkdir(timelineDirectory(cwd, episode), { recursive: true });
  const { path } = await resolveWorkspacePath(cwd, `交付/${episode}/时间线.json`, true);
  await writeWorkspaceFile(path, `${JSON.stringify(normalized, null, 2)}\n`);
  return normalized;
}

export function timelineDuration(timeline: ToonflowTimeline) {
  return timeline.clips.reduce((maximum, clip) => Math.max(maximum, clip.start + clip.duration), 0);
}

function seconds(value: number) {
  return Math.round(value * 1e6) / 1e6;
}

function srtTime(value: number) {
  const milliseconds = Math.round(value * 1000);
  return [Math.floor(milliseconds / 3600000), Math.floor(milliseconds / 60000) % 60, Math.floor(milliseconds / 1000) % 60]
    .map((part, index) => String(part).padStart(2, "0") + (index === 2 ? `,${String(milliseconds % 1000).padStart(3, "0")}` : ""))
    .join(":");
}

function buildSrt(subtitles: TimelineSubtitle[]) {
  return [...subtitles].sort((left, right) => left.start - right.start)
    .map((subtitle, index) => `${index + 1}\n${srtTime(subtitle.start)} --> ${srtTime(subtitle.start + subtitle.duration)}\n${subtitle.text.trim()}\n`)
    .join("\n");
}

async function resolveClipSource(cwd: string, src: string) {
  const { path } = await resolveWorkspacePath(cwd, src);
  return path;
}

function probe(ffmpeg: Awaited<ReturnType<typeof createWorkspaceFfmpeg>>, file: string) {
  return new Promise<ProbeInfo>((resolve, reject) => {
    ffmpeg.ffprobe(file, (error: Error | null, data) => {
      if (error) return reject(new Error(`无法读取素材信息 ${basename(file)}：${error.message}`));
      const video = data.streams.find(stream => stream.codec_type === "video");
      const duration = Number(data.format.duration ?? video?.duration ?? 0);
      if (!Number.isFinite(duration) || duration <= 0) return reject(new Error(`素材 ${basename(file)} 缺少有效时长`));
      resolve({
        duration,
        ...(video?.width ? { width: video.width } : {}),
        ...(video?.height ? { height: video.height } : {}),
        hasAudio: data.streams.some(stream => stream.codec_type === "audio"),
      });
    });
  });
}

async function runFfmpeg(ffmpeg: Awaited<ReturnType<typeof createWorkspaceFfmpeg>>, configure: (command: ReturnType<(typeof ffmpeg)>) => void) {
  await new Promise<void>((resolve, reject) => {
    const command = ffmpeg();
    configure(command);
    command.on("end", () => resolve()).on("error", error => reject(new Error(`FFmpeg 渲染失败：${error.message}`)));
    command.run();
  });
}

export type TimelineRenderResult = { video: string; subtitles?: string; duration: number };

export async function renderTimeline(cwd: string, episode: string, signal?: AbortSignal): Promise<TimelineRenderResult> {
  signal?.throwIfAborted();
  const timeline = await readTimeline(cwd, episode);
  const ffmpeg = await createWorkspaceFfmpeg(cwd, signal);
  const directory = timelineDirectory(cwd, episode);
  await mkdir(directory, { recursive: true });
  const output = join(directory, "成片.mp4");
  const sources = await Promise.all(timeline.clips.map(clip => resolveClipSource(cwd, clip.src)));
  const infos = await Promise.all(sources.map(source => probe(ffmpeg, source)));
  const audios = timeline.audios ?? [];
  const audioSources = await Promise.all(audios.map(audio => resolveClipSource(cwd, audio.src)));
  const audioInfos = await Promise.all(audioSources.map(source => probe(ffmpeg, source)));
  const filters: string[] = [];
  const videoLabels: string[] = [];
  const audioLabels: string[] = [];
  timeline.clips.forEach((clip, index) => {
    const offset = clip.in ?? 0;
    if (offset + clip.duration > infos[index].duration + 0.05) throw new Error(`片段 ${index} 的入点与时长超出素材 ${basename(sources[index])} 的实际长度`);
    filters.push(`[${index}:v]trim=start=${seconds(offset)}:duration=${seconds(clip.duration)},setpts=PTS-STARTPTS,scale=${timeline.width}:${timeline.height}:force_original_aspect_ratio=decrease,pad=${timeline.width}:${timeline.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${timeline.fps},format=yuv420p[v${index}]`);
    videoLabels.push(`[v${index}]`);
    if (infos[index].hasAudio) {
      filters.push(`[${index}:a]atrim=start=${seconds(offset)}:duration=${seconds(clip.duration)},asetpts=PTS-STARTPTS,adelay=${Math.round(clip.start * 1000)}[ca${index}]`);
      audioLabels.push(`[ca${index}]`);
    }
  });
  filters.push(`${videoLabels.join("")}concat=n=${timeline.clips.length}:v=1:a=0[vout]`);
  audios.forEach((audio, index) => {
    const inputIndex = timeline.clips.length + index;
    const offset = audio.in ?? 0;
    if (offset + audio.duration > audioInfos[index].duration + 0.05) throw new Error(`音频 ${index} 的入点与时长超出素材 ${basename(audioSources[index])} 的实际长度`);
    filters.push(`[${inputIndex}:a]atrim=start=${seconds(offset)}:duration=${seconds(audio.duration)},asetpts=PTS-STARTPTS,volume=${audio.volume ?? 1},adelay=${Math.round(audio.start * 1000)}[a${index}]`);
    audioLabels.push(`[a${index}]`);
  });
  if (audioLabels.length) filters.push(`${audioLabels.join("")}amix=inputs=${audioLabels.length}:duration=longest:normalize=0[aout]`);
  const duration = timelineDuration(timeline);
  const subtitlePath = timeline.subtitles?.length ? join(directory, "字幕.srt") : undefined;
  if (subtitlePath) await writeWorkspaceFile(subtitlePath, buildSrt(timeline.subtitles!));
  await runFfmpeg(ffmpeg, command => {
    sources.forEach(source => command.input(source));
    audioSources.forEach(source => command.input(source));
    command.complexFilter(filters, audioLabels.length ? ["vout", "aout"] : ["vout"])
      .outputOptions([...(audioLabels.length ? [] : ["-an"]), "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", ...(audioLabels.length ? ["-c:a", "aac", "-b:a", "192k"] : []), "-t", String(seconds(duration)), "-movflags", "+faststart", "-y"])
      .output(output);
  });
  return { video: output, ...(subtitlePath ? { subtitles: subtitlePath } : {}), duration };
}

function uid() {
  return randomUUID().replaceAll("-", "").toLowerCase();
}

function draftId() {
  return randomUUID().toUpperCase();
}

type JianyingSegmentBase = {
  enable_adjust: boolean;
  enable_color_correct_adjust: boolean;
  enable_color_curves: boolean;
  enable_color_match_adjust: boolean;
  enable_color_wheels: boolean;
  enable_lut: boolean;
  enable_smart_color_adjust: boolean;
  last_nonzero_volume: number;
  reverse: boolean;
  track_attribute: number;
  track_render_index: number;
  visible: boolean;
  id: string;
  material_id: string;
  target_timerange: { start: number; duration: number };
  common_keyframes: unknown[];
  keyframe_refs: unknown[];
  source_timerange: { start: number; duration: number } | null;
  speed: number;
  volume: number;
  extra_material_refs: string[];
  is_tone_modify: boolean;
  clip: null | Record<string, unknown>;
  render_index: number;
  /** 剪映可选字段：对齐 pyJianYingDraft 参考草稿，视频段为缩放值、文本段为缩放值、音频段为 null。 */
  uniform_scale?: { on: boolean; value: number } | null;
  hdr_settings?: { intensity: number; mode: number; nits: number } | null;
};

function segmentBase(materialId: string, start: number, duration: number, renderIndex: number, extra: string[]): JianyingSegmentBase {
  return {
    enable_adjust: true, enable_color_correct_adjust: false, enable_color_curves: true, enable_color_match_adjust: false,
    enable_color_wheels: true, enable_lut: true, enable_smart_color_adjust: false, last_nonzero_volume: 1,
    reverse: false, track_attribute: 0, track_render_index: 0, visible: true, id: uid(), material_id: materialId,
    target_timerange: { start: Math.round(start * 1e6), duration: Math.round(duration * 1e6) },
    common_keyframes: [], keyframe_refs: [], source_timerange: { start: Math.round(start * 1e6), duration: Math.round(duration * 1e6) },
    speed: 1, volume: 1, extra_material_refs: extra, is_tone_modify: false,
    clip: { alpha: 1, flip: { horizontal: false, vertical: false }, rotation: 0, scale: { x: 1, y: 1 }, transform: { x: 0, y: 0 } },
    render_index: renderIndex,
  };
}

function draftContent(timeline: ToonflowTimeline, files: { videos: { path: string; name: string; info: ProbeInfo }[]; audios: { path: string; name: string; info: ProbeInfo }[]; subtitles: TimelineSubtitle[] }) {
  const speeds: Record<string, unknown>[] = [];
  const videoMaterials: Record<string, unknown>[] = [];
  const audioMaterials: Record<string, unknown>[] = [];
  const textMaterials: Record<string, unknown>[] = [];
  const videoSegments = files.videos.map((video, index) => {
    const speedId = uid();
    speeds.push({ curve_speed: null, id: speedId, mode: 0, speed: 1, type: "speed" });
    const materialId = uid();
    const clip = timeline.clips[index];
    videoMaterials.push({
      audio_fade: null, category_id: "", category_name: "local", check_flag: 63487,
      crop: { upper_left_x: 0, upper_left_y: 0, upper_right_x: 1, upper_right_y: 0, lower_left_x: 0, lower_left_y: 1, lower_right_x: 1, lower_right_y: 1 },
      crop_ratio: "free", crop_scale: 1, duration: Math.round(video.info.duration * 1e6),
      height: video.info.height ?? timeline.height, width: video.info.width ?? timeline.width, id: materialId,
      local_material_id: "", material_id: materialId, material_name: video.name, media_path: "", path: video.path, type: "video",
    });
    const segment = segmentBase(materialId, clip.start, clip.duration, 0, [speedId]);
    segment.source_timerange = { start: Math.round((clip.in ?? 0) * 1e6), duration: Math.round(clip.duration * 1e6) };
    segment.clip = { alpha: 1, flip: { horizontal: false, vertical: false }, rotation: 0, scale: { x: 1, y: 1 }, transform: { x: 0, y: 0 } };
    segment.uniform_scale = { on: true, value: 1.0 };
    segment.hdr_settings = { intensity: 1.0, mode: 1, nits: 1000 };
    return segment;
  });
  const audioSegments = files.audios.map((audio, index) => {
    const speedId = uid();
    speeds.push({ curve_speed: null, id: speedId, mode: 0, speed: 1, type: "speed" });
    const materialId = uid();
    const clip = timeline.audios![index];
    audioMaterials.push({
      app_id: 0, category_id: "", category_name: "local", check_flag: 3, copyright_limit_type: "none",
      duration: Math.round(audio.info.duration * 1e6), effect_id: "", formula_id: "", id: materialId,
      local_material_id: materialId, music_id: materialId, name: audio.name, path: audio.path,
      source_platform: 0, type: "extract_music", wave_points: [],
    });
    const segment = segmentBase(materialId, clip.start, clip.duration, 1 + index, [speedId]);
    segment.source_timerange = { start: Math.round((clip.in ?? 0) * 1e6), duration: Math.round(clip.duration * 1e6) };
    segment.clip = null;
    segment.volume = clip.volume ?? 1;
    segment.hdr_settings = null;
    return segment;
  });
  const textSegments = files.subtitles.map((subtitle, index) => {
    const materialId = uid();
    const style = {
      styles: [{
        fill: { alpha: 1, content: { render_type: "solid", solid: { alpha: 1, color: [1, 1, 1] } } },
        range: [0, subtitle.text.length], size: 12, bold: true, italic: false, underline: false,
        strokes: [{ content: { solid: { alpha: 1, color: [0, 0, 0] } }, width: 0.06 }],
        font: { id: "", path: "" },
      }],
      text: subtitle.text,
    };
    textMaterials.push({
      id: materialId, content: JSON.stringify(style), typesetting: 0, alignment: 1, letter_spacing: 0,
      line_spacing: 0.02, line_feed: 1, line_max_width: 0.8, force_apply_line_max_width: false,
      check_flag: 15, type: "subtitle", global_alpha: 1,
    });
    const segment = segmentBase(materialId, subtitle.start, subtitle.duration, 100 + index, []);
    segment.source_timerange = null;
    segment.clip = { alpha: 1, flip: { horizontal: false, vertical: false }, rotation: 0, scale: { x: 1, y: 1 }, transform: { x: 0, y: 0 } };
    segment.uniform_scale = { on: true, value: 1.0 };
    return segment;
  });
  const duration = timelineDuration(timeline);
  const tracks = [
    { attribute: 0, flag: 0, id: uid(), is_default_name: false, name: "video", type: "video", segments: videoSegments },
    ...(audioSegments.length ? [{ attribute: 0, flag: 0, id: uid(), is_default_name: false, name: "audio", type: "audio", segments: audioSegments }] : []),
    ...(textSegments.length ? [{ attribute: 0, flag: 0, id: uid(), is_default_name: false, name: "text", type: "text", segments: textSegments }] : []),
  ];
  const materials: Record<string, unknown[]> = {
    ai_translates: [], audio_balances: [], audio_effects: [], audio_fades: [], audio_track_indexes: [],
    audios: audioMaterials, beats: [], canvases: [], chromas: [], common_mask: [], color_curves: [],
    digital_humans: [], drafts: [], effects: [], flowers: [], green_screens: [], handwrites: [], hsl: [],
    images: [], log_color_wheels: [], loudnesses: [], manual_deformations: [], masks: [], material_animations: [],
    material_colors: [], multi_language_refs: [], placeholders: [], plugin_effects: [], primary_color_wheels: [],
    realtime_denoises: [], shapes: [], smart_crops: [], smart_relights: [], sound_channel_mappings: [],
    speeds, stickers: [], tail_leaders: [], text_templates: [], texts: textMaterials, time_marks: [],
    transitions: [], video_effects: [], video_trackings: [], videos: videoMaterials, vocal_beautifys: [], vocal_separations: [],
  };
  return {
    canvas_config: { width: timeline.width, height: timeline.height, ratio: "original" },
    color_space: 0,
    config: {
      adjust_max_index: 1, attachment_info: [], combination_max_index: 1, export_range: null,
      extract_audio_last_index: 1, lyrics_recognition_id: "", lyrics_sync: true, lyrics_taskinfo: [],
      maintrack_adsorb: true, material_save_mode: 0, multi_language_current: "none", multi_language_list: [],
      multi_language_main: "none", multi_language_mode: "none", original_sound_last_index: 1,
      record_audio_last_index: 1, sticker_max_index: 1, subtitle_keywords_config: null, subtitle_recognition_id: "",
      subtitle_sync: true, subtitle_taskinfo: [], system_font_list: [], video_mute: false, zoom_info_params: null,
    },
    cover: null, create_time: Math.floor(Date.now() / 1000), duration: Math.round(duration * 1e6), extra_info: null,
    fps: timeline.fps, free_render_index_mode_on: false, group_container: null, id: draftId(),
    keyframe_graph_list: [],
    keyframes: { adjusts: [], audios: [], effects: [], filters: [], handwrites: [], stickers: [], texts: [], videos: [] },
    last_modified_platform: { app_id: 3704, app_source: "lv", app_version: "5.9.0", os: "windows" },
    platform: { app_id: 3704, app_source: "lv", app_version: "5.9.0", os: "windows" },
    mutable_config: null, name: timeline.episode, new_version: "110.0.0", relationships: [],
    render_index_track_mode_on: false, retouch_cover: null, source: "default", static_cover_image_path: "",
    time_marks: null, update_time: Math.floor(Date.now() / 1000), version: 360000, materials, tracks,
  };
}

function draftMeta(name: string, id: string, folder: string, duration: number) {
  return {
    cloud_package_completed_time: "", draft_cloud_capcut_purchase_info: "", draft_cloud_last_action_download: false,
    draft_cloud_materials: [], draft_cloud_purchase_info: "", draft_cloud_template_id: "", draft_cloud_tutorial_info: "",
    draft_cloud_videocut_purchase_info: "", draft_cover: "", draft_deeplink_url: "",
    draft_enterprise_info: { draft_enterprise_extra: "", draft_enterprise_id: "", draft_enterprise_name: "", enterprise_material: [] },
    draft_fold_path: folder, draft_id: id, draft_is_ai_packaging_used: false, draft_is_ai_shorts: false,
    draft_is_ai_translate: false, draft_is_article_video_draft: false, draft_is_from_deeplink: "false",
    draft_is_invisible: false,
    draft_materials: [0, 1, 2, 3, 6, 7, 8].map(type => ({ type, value: [] })),
    draft_materials_copied_info: [], draft_name: name, draft_new_version: "", draft_removable_storage_device: "",
    draft_root_path: "", draft_segment_extra_info: [], draft_type: "",
    tm_draft_cloud_completed: "", tm_draft_cloud_modified: 0, tm_draft_removed: 0,
    tm_duration: Math.round(duration * 1e6),
  };
}

export type JianyingExportResult = { directory: string; draftContent: string; draftInfo: string; draftMeta: string; materials: number };

export async function exportJianyingDraft(cwd: string, episode: string, signal?: AbortSignal): Promise<JianyingExportResult> {
  signal?.throwIfAborted();
  const timeline = await readTimeline(cwd, episode);
  const ffmpeg = await createWorkspaceFfmpeg(cwd, signal);
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const directory = join(timelineDirectory(cwd, episode), "剪映草稿", `${episode}-${stamp}`);
  const materialDirectory = join(directory, "素材");
  await mkdir(materialDirectory, { recursive: true });
  const videoSources = await Promise.all(timeline.clips.map(clip => resolveClipSource(cwd, clip.src)));
  const audioSources = await Promise.all((timeline.audios ?? []).map(audio => resolveClipSource(cwd, audio.src)));
  const videoInfos = await Promise.all(videoSources.map(source => probe(ffmpeg, source)));
  const audioInfos = await Promise.all(audioSources.map(source => probe(ffmpeg, source)));
  const videos = [] as { path: string; name: string; info: ProbeInfo }[];
  for (let index = 0; index < videoSources.length; index++) {
    signal?.throwIfAborted();
    const name = `${String(index + 1).padStart(2, "0")}-${basename(videoSources[index])}`;
    const target = join(materialDirectory, name);
    await copyWorkspaceFile(videoSources[index], target);
    videos.push({ path: target, name, info: videoInfos[index] });
  }
  const audios = [] as { path: string; name: string; info: ProbeInfo }[];
  for (let index = 0; index < audioSources.length; index++) {
    signal?.throwIfAborted();
    const name = `audio-${String(index + 1).padStart(2, "0")}-${basename(audioSources[index])}`;
    const target = join(materialDirectory, name);
    await copyWorkspaceFile(audioSources[index], target);
    audios.push({ path: target, name, info: audioInfos[index] });
  }
  const content = draftContent(timeline, { videos, audios, subtitles: timeline.subtitles ?? [] });
  const meta = draftMeta(episode, draftId(), directory, timelineDuration(timeline));
  const draftContentPath = join(directory, "draft_content.json");
  const draftInfoPath = join(directory, "draft_info.json");
  const draftMetaPath = join(directory, "draft_meta_info.json");
  await writeWorkspaceFile(draftContentPath, JSON.stringify(content));
  await writeWorkspaceFile(draftInfoPath, JSON.stringify(content));
  await writeWorkspaceFile(draftMetaPath, JSON.stringify(meta, null, 1));
  return { directory, draftContent: draftContentPath, draftInfo: draftInfoPath, draftMeta: draftMetaPath, materials: videos.length + audios.length };
}
