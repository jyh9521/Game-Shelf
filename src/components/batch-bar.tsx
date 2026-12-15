"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { statuses, statusLabels } from "@/lib/domain";
import type { CollectionSummary } from "@/lib/collections";

export function BatchBar({
  selected,
  pageIds,
  onSelect,
  onDone,
  onClose,
}: {
  selected: Set<string>;
  pageIds: string[];
  onSelect: (ids: Set<string>) => void;
  onDone: (message: string) => Promise<void>;
  onClose: () => void;
}) {
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [status, setStatus] = useState("");
  const [collection, setCollection] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    void api<CollectionSummary[]>("collections")
      .then(setCollections)
      .catch((e) => setError(e.message));
  }, []);
  const count = selected.size;
  async function apply(change: Record<string, unknown>, message: string) {
    setBusy(true);
    setError("");
    try {
      await api("games/batch", "POST", { gameIds: [...selected], ...change });
      await onDone(message.replace("{n}", String(count)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const collectionName = collections.find((c) => c.id === collection)?.name ?? "";
  return (
    <section className="batch-bar" aria-label="批量整理">
      <div className="batch-head">
        <strong>已选 {count} 款</strong>
        <button
          disabled={busy}
          onClick={() =>
            onSelect(
              allOnPage
                ? new Set([...selected].filter((id) => !pageIds.includes(id)))
                : new Set([...selected, ...pageIds]),
            )
          }
        >
          {allOnPage ? "取消本页" : "全选本页"}
        </button>
        <button disabled={busy || !count} onClick={() => onSelect(new Set())}>
          清除选择
        </button>
        <button disabled={busy} onClick={onClose}>
          完成
        </button>
      </div>
      <div className="batch-actions">
        <label>
          游玩状态
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">选择状态</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabels[s]}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={busy || !count || !status}
          onClick={() =>
            void apply(
              { status },
              `已将 {n} 款作品改为「${statusLabels[status as keyof typeof statusLabels]}」。`,
            )
          }
        >
          改状态
        </button>
        <button
          disabled={busy || !count}
          onClick={() => void apply({ favorite: true }, "已收藏 {n} 款作品。")}
        >
          ☆ 收藏
        </button>
        <button
          disabled={busy || !count}
          onClick={() => void apply({ favorite: false }, "已取消收藏 {n} 款作品。")}
        >
          取消收藏
        </button>
        <label>
          合集
          <select value={collection} onChange={(e) => setCollection(e.target.value)}>
            <option value="">{collections.length ? "选择合集" : "还没有合集"}</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={busy || !count || !collection}
          onClick={() =>
            void apply(
              { collectionId: collection, inCollection: true },
              `已把 {n} 款作品加入「${collectionName}」。`,
            )
          }
        >
          加入合集
        </button>
        <button
          disabled={busy || !count || !collection}
          onClick={() =>
            void apply(
              { collectionId: collection, inCollection: false },
              `已把 {n} 款作品移出「${collectionName}」。`,
            )
          }
        >
          移出合集
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
