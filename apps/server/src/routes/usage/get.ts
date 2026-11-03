import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", validateFields({
  directory: z.string().min(1).max(4096),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
}, "query"), async (req, res) => {
  const directory = await u.workspace.resolveWorkspace(req, req.query.directory as string);
  const limit = req.query.limit === undefined ? 200 : Number(req.query.limit);
  const summary = await u.mediaUsage.getUsageSummary(directory, limit);
  res.set("Cache-Control", "no-store").json(success(summary));
});
