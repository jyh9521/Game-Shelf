"use client";
import { useState } from "react";
import { api } from "@/lib/client-api";
import { statusLabels } from "@/lib/domain";

type Row = {
  file: string;
  title?: string;
  status?: keyof typeof statusLabels;
  rating?: number | null;
  platforms?: string[];
  events?: number;
  wishlist?: boolean;
  duplicate?: string | null;
  error: string | null;
};
type Files = { files: { name: string; text: string }[] };

export function BlogImport({ onImported }: { onImported: () => Promise<void> }) {
  const [files, setFiles] = useState<Files | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function pick(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setMessage("");
    try {
      const picked = [...list].filter((f) => /\.md$/i.test(f.name));
      const data = {
        files: await Promise.all(picked.map(async (f) => ({ name: f.name, text: await f.text() }))),
      };
      setFiles(data);
      setRows(await api<Row[]>("import/blog/preview", "POST", data));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    if (!files) return;
    setBusy(true);
    try {
      const r = await api<{
        created: number;
        skipped: number;
        failed: { file: string; error: string }[];
      }>("import/blog", "POST", files);
      setMessage(
        `已导入 ${r.created} 款，跳过已存在 ${r.skipped} 款` +
          (r.failed.length
            ? `，失败 ${r.failed.length} 款：${r.failed.map((f) => f.file + "（" + f.error + "）").join("；")}`
            : "。"),
      );
      setFiles(null);
      setRows([]);
      await onImported();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const fresh = rows.filter((r) => !r.error && !r.duplicate);
  const dupes = rows.filter((r) => r.duplicate).length;
  const errors = rows.filter((r) => r.error).length;
  return (
    <section className="panel blog-import">
      <span className="panel-icon">✎</span>
      <h2>从博客游戏档案导入</h2>
      <p>
        选择博客 <code>content/games</code> 下的 .md 文件（可多选或全选），读取 YAML
        头中的标题、封面、简介、状态、时间线、游玩时长、评分与平台。按标题判重，已在库中的作品会跳过。
      </p>
      <label className="file-picker">
        选择 Markdown 档案
        <input
          type="file"
          accept=".md,text/markdown"
          multiple
          disabled={busy}
          onChange={(e) => {
            void pick(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {rows.length > 0 && (
        <div className="restore-preview">
          <strong>
            {fresh.length} 款可导入 · {dupes} 款已存在 · {errors} 个无法读取
          </strong>
          <ul className="blog-import-list">
            {rows.slice(0, 200).map((r) => (
              <li key={r.file} className={r.error ? "bad" : r.duplicate ? "dupe" : ""}>
                <b>{r.title ?? r.file}</b>
                {r.error ? (
                  <span>{r.error}</span>
                ) : r.duplicate ? (
                  <span>已存在：{r.duplicate}</span>
                ) : (
                  <span>
                    {r.wishlist ? "愿望单" : statusLabels[r.status!]}
                    {r.rating !== null && r.rating !== undefined && ` · ${r.rating.toFixed(2)}`}
                    {r.platforms?.length ? ` · ${r.platforms.join(" / ")}` : ""}
                    {r.events ? ` · ${r.events} 条记录` : ""}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {rows.length > 200 && <p className="muted">仅显示前 200 条。</p>}
          <button
            className="primary"
            disabled={busy || !fresh.length}
            onClick={() => void commit()}
          >
            {busy ? "正在导入…" : `导入 ${fresh.length} 款`}
          </button>
        </div>
      )}
      {message && <p className="muted">{message}</p>}
    </section>
  );
}
