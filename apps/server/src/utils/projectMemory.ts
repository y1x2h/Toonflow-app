import { createHash } from "node:crypto";
import { lstat, mkdir, readFile } from "@toonflow/file";
import { dirname } from "node:path";
import { lockWorkspaceFiles, resolveWorkspacePath, writeWorkspaceFile } from "@/utils/workspace/files";

const relativePath = ".agent/memory.md";
const maxLength = 20000;

function result(content: string) {
  return { content, revision: createHash("sha256").update(content).digest("hex") };
}

export async function projectMemoryPath(cwd: string, create = false) {
  return (await resolveWorkspacePath(cwd, relativePath, create)).path;
}

async function readContent(cwd: string) {
  const path = await projectMemoryPath(cwd);
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info) return "";
  if (info.isSymbolicLink()) throw Object.assign(new Error("不能通过符号链接访问项目记忆"), { status: 403 });
  if (!info.isFile()) throw Object.assign(new Error("项目记忆必须是普通文件"), { status: 400 });
  if (info.size > maxLength * 3 + 3) throw Object.assign(new Error(`项目记忆不能超过 ${maxLength} 个字符`), { status: 413 });
  const content = (await readFile(path, "utf8")).replace(/^\uFEFF/, "");
  if (content.length > maxLength) throw Object.assign(new Error(`项目记忆不能超过 ${maxLength} 个字符`), { status: 413 });
  return content;
}

export async function readProjectMemory(cwd: string) {
  return result(await readContent(cwd));
}

export async function saveProjectMemory(cwd: string, content: string, revision: string) {
  content = content.replace(/^\uFEFF/, "");
  if (content.length > maxLength) throw Object.assign(new Error(`项目记忆不能超过 ${maxLength} 个字符`), { status: 413 });
  const path = await projectMemoryPath(cwd, true);
  const release = lockWorkspaceFiles([path]);
  try {
    if (revision !== result(await readContent(cwd)).revision) {
      throw Object.assign(new Error("项目记忆已被其他操作更新，请重新读取后再保存，避免覆盖最新内容"), { status: 409 });
    }
    await mkdir(dirname(path), { recursive: true });
    await writeWorkspaceFile(path, content);
    return result(content);
  } finally { release(); }
}
