import { ElMessageBox } from "element-plus";
import type { NodeMediaPrice, NodeMediaPriceRequest } from "@toonflow/nodes-scaffold/nodeAi";
import { sumMediaPrices } from "./useMediaPrice";

type MediaPriceAi = {
  getMediaPrice: (input: NodeMediaPriceRequest) => Promise<NodeMediaPrice | null>;
};

export type GenerationPreview = {
  mediaType: "image" | "video" | "audio";
  model: { providerId: string; modelId: string; label: string };
  params: Array<{ label: string; value: string }>;
  references: { image: number; video: number; audio: number; text: number };
  supportsPrice: boolean;
  price?: string;
};

const mediaTypeLabel: Record<GenerationPreview["mediaType"], string> = {
  image: "图片",
  video: "视频",
  audio: "音频",
};

// ACT: 价格查询带 3 秒超时，避免供应商接口慢时阻塞确认；查询失败不阻止生成，仅显示暂无价格。
export async function buildGenerationPreview(
  base: Omit<GenerationPreview, "price">,
  ai: MediaPriceAi,
  priceRequest: NodeMediaPriceRequest | NodeMediaPriceRequest[],
): Promise<GenerationPreview> {
  let price: string | undefined;
  if (base.supportsPrice) {
    const requests = Array.isArray(priceRequest) ? priceRequest : [priceRequest];
    try {
      const result = await Promise.race([
        Promise.all(requests.map(request => ai.getMediaPrice(request))).then(sumMediaPrices),
        new Promise<NodeMediaPrice | null>(resolve => setTimeout(() => resolve(null), 3000)),
      ]);
      price = result?.price;
    } catch {
      // 价格查询失败不阻塞确认，留给媒体价格组件展示详情。
    }
  }
  return { ...base, price };
}

function buildMessage(preview: GenerationPreview): string {
  const lines = [
    `即将生成${mediaTypeLabel[preview.mediaType]}`,
    `模型：${preview.model.label}（${preview.model.providerId} / ${preview.model.modelId}）`,
  ];
  if (preview.params.length) {
    lines.push("参数：");
    lines.push(...preview.params.map(item => `  ${item.label}：${item.value}`));
  }
  const referenceParts = [
    preview.references.image ? `图片 ${preview.references.image}` : "",
    preview.references.video ? `视频 ${preview.references.video}` : "",
    preview.references.audio ? `音频 ${preview.references.audio}` : "",
    preview.references.text ? `文本 ${preview.references.text}` : "",
  ].filter(Boolean);
  if (referenceParts.length) lines.push(`参考素材：${referenceParts.join("、")}`);
  const priceText = preview.supportsPrice ? preview.price ?? "暂无预估价格" : "当前供应商未提供预估价格";
  lines.push(`预估价格：${priceText}`);
  lines.push("", "确认后将调用供应商接口生成，可能产生费用。");
  return lines.join("\n");
}

export async function confirmGeneration(preview: GenerationPreview): Promise<boolean> {
  try {
    await ElMessageBox.confirm(buildMessage(preview), "确认生成", {
      confirmButtonText: "确认生成",
      cancelButtonText: "取消",
      type: "warning",
      distinguishCancelAndClose: true,
    });
    return true;
  } catch {
    return false;
  }
}
