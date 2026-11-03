<template>
  <el-dialog v-model="visible" class="usageDialog" :title="translate('生成用量')" width="min(880px, 94vw)" appendToBody @open="load">
    <div v-loading="loading" class="usageBody">
      <el-alert v-if="error" type="error" :title="error" :closable="false" showIcon />
      <template v-else-if="summary">
        <div class="summaryGrid">
          <div class="summaryCard">
            <span class="summaryLabel">{{ translate("调用次数") }}</span>
            <strong class="summaryValue">{{ summary.total.count }}</strong>
            <span class="summaryHint">{{ translate("成功") }} {{ summary.total.succeeded }} · {{ translate("失败") }} {{ summary.total.failed }} · {{ translate("取消") }} {{ summary.total.cancelled }}</span>
          </div>
          <div class="summaryCard">
            <span class="summaryLabel">{{ translate("产出文件") }}</span>
            <strong class="summaryValue">{{ summary.total.files }}</strong>
            <span class="summaryHint">{{ translate("图片、视频与音频总数") }}</span>
          </div>
          <div class="summaryCard">
            <span class="summaryLabel">{{ translate("费用估算") }}</span>
            <strong class="summaryValue">{{ formatCosts(summary.costs) }}</strong>
            <span class="summaryHint">{{ translate("已估价") }} {{ summary.total.priced }} · {{ translate("未估价") }} {{ summary.total.unpriced }}</span>
          </div>
        </div>

        <el-table v-if="summary.byEpisode.length" :data="summary.byEpisode" class="usageTable" size="small" :emptyText="translate('暂无记录')">
          <el-table-column prop="episode" :label="translate('集')" min-width="120" />
          <el-table-column prop="count" :label="translate('调用次数')" width="100" align="right" />
          <el-table-column prop="files" :label="translate('产出文件')" width="100" align="right" />
          <el-table-column :label="translate('费用估算')" min-width="160" align="right">
            <template #default="{ row }">{{ formatCosts(row.costs) }}</template>
          </el-table-column>
        </el-table>

        <el-table v-if="summary.records.length" :data="summary.records" class="usageTable" size="small" maxHeight="300" :emptyText="translate('暂无记录')">
          <el-table-column :label="translate('时间')" width="150">
            <template #default="{ row }">{{ formatTime(row.at) }}</template>
          </el-table-column>
          <el-table-column prop="episode" :label="translate('集')" width="92">
            <template #default="{ row }">{{ row.episode || "—" }}</template>
          </el-table-column>
          <el-table-column :label="translate('类型')" width="72">
            <template #default="{ row }">{{ mediaTypeLabel(row.mediaType) }}</template>
          </el-table-column>
          <el-table-column :label="translate('模型')" min-width="180">
            <template #default="{ row }">{{ row.providerId }} / {{ row.modelId }}</template>
          </el-table-column>
          <el-table-column :label="translate('状态')" width="82">
            <template #default="{ row }">
              <el-tag size="small" :type="row.state === 'succeeded' ? 'success' : row.state === 'failed' ? 'danger' : 'info'">{{ stateLabel(row.state) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="fileCount" :label="translate('文件')" width="66" align="right" />
          <el-table-column :label="translate('费用')" min-width="140" align="right">
            <template #default="{ row }">{{ row.priceText || "—" }}</template>
          </el-table-column>
        </el-table>

        <el-empty v-if="!summary.records.length" :description="translate('本工作区还没有生成记录')" :imageSize="72" />
        <p class="usageNote">{{ translate("费用为供应商当前报价的估算值，实际扣费以供应商账单为准。") }}</p>
      </template>
      <el-empty v-else-if="!loading" :description="translate('暂无数据')" :imageSize="72" />
    </div>
    <template #footer>
      <el-button :loading="loading" @click="load">{{ translate("刷新") }}</el-button>
      <el-button type="primary" @click="visible = false">{{ translate("关闭") }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { translate } from "@toonflow/i18n/vue";
import { getUsageSummary, type UsageCost, type UsageSummary } from "@/lib/usage";

const visible = defineModel<boolean>({ required: true });
const props = defineProps<{ directory?: string }>();
const loading = ref(false);
const error = ref("");
const summary = ref<UsageSummary>();
let controller: AbortController | undefined;

function formatCosts(costs: UsageCost[]) {
  return costs.length ? costs.map(cost => `${cost.amount.toLocaleString()} ${cost.unit}`).join(" + ") : "—";
}

function formatTime(at: number) {
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
}

function mediaTypeLabel(mediaType: string) {
  return ({ image: translate("图片"), video: translate("视频"), audio: translate("音频") } as Record<string, string>)[mediaType] ?? mediaType;
}

function stateLabel(state: string) {
  return ({ succeeded: translate("成功"), failed: translate("失败"), cancelled: translate("取消") } as Record<string, string>)[state] ?? state;
}

async function load() {
  if (!props.directory) return;
  controller?.abort();
  controller = new AbortController();
  loading.value = true;
  error.value = "";
  try {
    summary.value = await getUsageSummary(props.directory, 200, controller.signal);
  } catch (reason) {
    if (!controller.signal.aborted) error.value = reason instanceof Error ? reason.message : translate("读取生成用量失败");
  } finally {
    if (controller && !controller.signal.aborted) loading.value = false;
  }
}

watch(() => props.directory, () => { if (visible.value) void load(); });
</script>

<style scoped lang="scss">
.usageBody {
  min-height: 160px;
}
.summaryGrid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.summaryCard {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
}
.summaryLabel { color: var(--el-text-color-secondary); font-size: 12px; }
.summaryValue { font-size: 20px; }
.summaryHint { color: var(--el-text-color-secondary); font-size: 12px; }
.usageTable { width: 100%; }
.usageTable + .usageTable { margin-top: 14px; }
.usageNote { margin: 12px 0 0; color: var(--el-text-color-secondary); font-size: 12px; }
</style>
