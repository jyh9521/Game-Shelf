"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { wishPriorityLabels } from "@/lib/wishlist-labels";
import type { WishlistEntry } from "@/lib/wishlist";

export function WishlistView({
  revision,
  onAdd,
  onOpen,
  onChanged,
}: {
  revision: number;
  onAdd: () => void;
  onOpen: (gameId: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [items, setItems] = useState<WishlistEntry[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    api<WishlistEntry[]>("wishlist")
      .then((d) => current && (setItems(d), setError("")))
      .catch((e) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [revision, refresh]);
  async function change(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      setRefresh((n) => n + 1);
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>愿望单</h1>
          <p>记下还没入手的游戏。登记拥有版本后会自动移入游戏库。</p>
        </div>
        <button className="primary" onClick={onAdd}>
          ＋ 加入愿望单
        </button>
      </section>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!items ? (
        !error && <p role="status">正在读取愿望单…</p>
      ) : !items.length ? (
        <section className="empty">
          <div className="empty-mark">☆</div>
          <h2>愿望单还是空的</h2>
          <p>看到想玩的游戏时先记下来，可以用外部资料源补全封面和简介。</p>
        </section>
      ) : (
        <section className="panel wish-list">
          {[1, 2, 3].map((priority) => {
            const group = items.filter((i) => (i.wishPriority || 2) === priority);
            if (!group.length) return null;
            return (
              <div key={priority}>
                <h2>
                  {wishPriorityLabels[priority]} <span className="count">{group.length}</span>
                </h2>
                {group.map((item) => (
                  <div className="wish-row" key={item.gameId}>
                    <button className="wish-open" onClick={() => onOpen(item.gameId)}>
                      <span
                        className={`journal-thumb tone-${item.title.length % 5}`}
                        aria-hidden="true"
                      >
                        {item.coverUrl ? (
                          <img src={item.coverUrl} alt="" referrerPolicy="no-referrer" />
                        ) : (
                          item.title.slice(0, 2)
                        )}
                      </span>
                      <span>
                        <strong>{item.title}</strong>
                        <small>
                          {[item.genre || "未分类", `${item.addedAt} 加入`].join(" · ")}
                          {item.memo && " · " + item.memo.slice(0, 60)}
                        </small>
                      </span>
                    </button>
                    <select
                      aria-label={`「${item.title}」的优先级`}
                      disabled={busy}
                      value={item.wishPriority || 2}
                      onChange={(e) =>
                        void change(() =>
                          api("wishlist/" + item.gameId, "PUT", {
                            priority: Number(e.target.value),
                          }),
                        )
                      }
                    >
                      {[1, 2, 3].map((n) => (
                        <option key={n} value={n}>
                          {wishPriorityLabels[n]}
                        </option>
                      ))}
                    </select>
                    <button disabled={busy} onClick={() => onOpen(item.gameId)}>
                      已入手
                    </button>
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
