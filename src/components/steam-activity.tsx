"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import type { BatchReport, SteamIgnoreRecord } from "@/lib/steam-import-domain";

type Page<T> = { items: T[]; pages: number };
const outcomeLabels = {
  created: "新增",
  updated: "更新",
  skipped: "跳过",
  failed: "失败",
  rolledBack: "未写入",
};

export function SteamActivity({
  revision,
  account,
  busy,
  onRetry,
  onUndo,
}: {
  revision: number;
  account: string | undefined;
  busy: boolean;
  onRetry: (id: string) => void;
  onUndo: (id: string) => void;
}) {
  const [historyPage, setHistoryPage] = useState(1),
    [ignorePage, setIgnorePage] = useState(1);
  const [history, setHistory] = useState<Page<BatchReport>>(),
    [rules, setRules] = useState<Page<SteamIgnoreRecord>>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void Promise.all([
      api<Page<BatchReport>>("steam/history?page=" + historyPage),
      api<Page<SteamIgnoreRecord>>("steam/ignores?page=" + ignorePage),
    ])
      .then(([records, ignores]) => {
        if (!current) return;
        setHistory(records);
        setRules(ignores);
        setError("");
        if (historyPage > records.pages) setHistoryPage(records.pages);
        if (ignorePage > ignores.pages) setIgnorePage(ignores.pages);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [revision, historyPage, ignorePage]);
  function pagination(page: number, pages: number, navigate: (n: number) => void) {
    if (pages <= 1) return null;
    return (
      <div className="relation-pagination">
        <button disabled={busy || page <= 1} onClick={() => navigate(page - 1)}>
          上一页
        </button>
        <span>
          {page} / {pages}
        </span>
        <button disabled={busy || page >= pages} onClick={() => navigate(page + 1)}>
          下一页
        </button>
      </div>
    );
  }
  return (
    <section className="panel steam-preview steam-activity" aria-label="Steam 操作记录">
      <h2>导入与时长历史</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {history?.items.length === 0 && <p>首次确认导入或更新时长后，这里会显示每项的处理结果。</p>}
      {history?.items.map((b) => (
        <details key={b.id} className="batch-report">
          <summary>
            <strong>
              {b.kind === "import" ? "确认导入" : "时长更新"} · {b.succeeded ? "完成" : "失败"}
            </strong>
            <span>
              {new Date(b.finishedAt).toLocaleString()} · 本批 {b.items.length} 项
            </span>
            <small>
              {Object.entries(outcomeLabels)
                .map(([state, label]) => {
                  const count = b.items.filter((i) => i.outcome === state).length;
                  return count ? label + " " + count : null;
                })
                .filter(Boolean)
                .join(" · ")}
            </small>
          </summary>
          <p>
            Steam {b.steamId} · {new Date(b.startedAt).toLocaleTimeString()} 至{" "}
            {new Date(b.finishedAt).toLocaleTimeString()}
          </p>
          {b.error && <p className="error">{b.error}</p>}
          <ul>
            {b.items.map((i) => (
              <li key={i.appid}>
                {i.title}（{i.appid}） · {outcomeLabels[i.outcome]}
                {i.after !== undefined && (
                  <>
                    {" "}
                    · {i.before == null ? "未知" : i.before / 60 + " 分钟"} → {i.after / 60} 分钟
                  </>
                )}
              </li>
            ))}
          </ul>
          {!b.succeeded && (
            <button disabled={busy || account !== b.steamId} onClick={() => onRetry(b.id)}>
              重新预览此批次
            </button>
          )}
          {!b.succeeded && account !== b.steamId && <small>连接原 Steam 账号后可以重试。</small>}
        </details>
      ))}
      {history && pagination(historyPage, history.pages, setHistoryPage)}
      <h3>已忽略的 Steam 游戏</h3>
      {rules?.items.length === 0 && <p>暂无忽略规则。</p>}
      {rules?.items.map((r) => (
        <div className="ignore-row" key={r.id}>
          <div>
            <strong>{r.title}</strong>
            <small>
              Steam {r.steamId} · AppID {r.appid}
            </small>
          </div>
          <button disabled={busy} onClick={() => onUndo(r.id)}>
            解除忽略
          </button>
        </div>
      ))}
      {rules && pagination(ignorePage, rules.pages, setIgnorePage)}
    </section>
  );
}
