"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { formatPrice, statuses, statusLabels } from "@/lib/domain";
import type { CollectionOverview } from "@/lib/collection-overview";
import type { CollectionSummary } from "@/lib/collections";

export type BrowseFilter = {
  collection?: { id: string; name: string };
  platform?: string;
  status?: string;
};

export function Overview({
  revision,
  browse,
  onPick,
}: {
  revision: number;
  browse: (f: BrowseFilter) => void;
  onPick?: (collectionId: string) => void;
}) {
  const [data, setData] = useState<CollectionOverview>();
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [name, setName] = useState(""),
    [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    void Promise.all([api<CollectionOverview>("overview"), api<CollectionSummary[]>("collections")])
      .then(([d, c]) => {
        if (current) {
          setData(d);
          setCollections(c);
          setError("");
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [revision, refresh]);
  async function change(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      setName("");
      setEditing(null);
      setRefresh((n) => n + 1);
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
          <h1>收藏总览</h1>
          <p>按作品看收藏，按拥有记录看版本与渠道。</p>
        </div>
      </section>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {data ? (
        <>
          <div className="overview-counts">
            {(
              [
                ["拥有的作品", data.works],
                ["发行版本", data.releases],
                ["拥有记录", data.items],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <p className="entitlements">
            有效永久收藏 {data.permanent} 款 · 有效订阅 {data.subscribed} 款 · 有未确认权益{" "}
            {data.unknown} 款。每类按作品去重，同一作品可出现在多类中。
          </p>
          <div className="overview-grid">
            <section className="panel">
              <h2>平台分布</h2>
              <p>每个平台上的拥有作品数。点平台可查看作品。</p>
              {!data.platforms.length && <p>登记拥有版本后，平台分布会出现在这里。</p>}
              {data.platforms.map((p) => (
                <button
                  className="distribution"
                  key={p.id}
                  onClick={() => browse({ platform: p.id })}
                >
                  <span>{p.name}</span>
                  <strong>{p.count} 款</strong>
                  <span className="bar-track">
                    <i style={{ width: (100 * p.count) / data.platforms[0].count + "%" }} />
                  </span>
                </button>
              ))}
            </section>
            <section className="panel">
              <h2>游玩进度</h2>
              <p>按个人作品档案统计。点状态可查看清单。</p>
              <div className="status-grid">
                {statuses.map((s) => (
                  <button key={s} onClick={() => browse({ status: s })}>
                    {statusLabels[s]} <strong>{data.statuses[s] ?? 0}</strong>
                  </button>
                ))}
              </div>
              {!!data.stores.length && (
                <details className="store-counts">
                  <summary>各渠道拥有记录数</summary>
                  <ul>
                    {data.stores.map((s) => (
                      <li key={s.name ?? ""}>
                        {s.name ?? "未指定渠道"} · {s.count} 份
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          </div>
          <section className="panel spending-panel">
            <h2>购入花费</h2>
            {!data.spending.length ? (
              <p>在拥有记录里填写购入价格后，这里会按年份、平台和渠道汇总花费。</p>
            ) : (
              <>
                <p>按拥有记录的购入价格汇总，不同币种分开统计，不做汇率换算。</p>
                {data.spending.map((s) => (
                  <div className="spending" key={s.currency}>
                    <div className="spending-total">
                      <strong>{formatPrice(s.total, s.currency)}</strong>
                      <span>{s.count} 份有价格的拥有记录</span>
                    </div>
                    <div className="spending-lists">
                      {(
                        [
                          ["按年份", s.years, "年份未记录"],
                          ["按平台", s.platforms, "平台未知"],
                          ["按渠道", s.stores, "未指定渠道"],
                        ] as const
                      ).map(([label, rows, fallback]) => (
                        <div key={label}>
                          <h3>{label}</h3>
                          {rows.map((r) => (
                            <div className="distribution" key={r.name}>
                              <span>{r.name || fallback}</span>
                              <strong>{formatPrice(r.total, s.currency)}</strong>
                              <span className="bar-track">
                                <i
                                  style={{
                                    width:
                                      (100 * r.total) / Math.max(...rows.map((x) => x.total), 1) +
                                      "%",
                                  }}
                                />
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </section>
        </>
      ) : (
        !error && <p role="status">正在统计收藏…</p>
      )}
      <section className="panel collection-panel">
        <h2>我的合集</h2>
        <p>在作品详情里加入合集，一款作品可以放进多个合集。</p>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void change(() =>
              api(editing ? "collections/" + editing : "collections", editing ? "PUT" : "POST", {
                name,
              }),
            );
          }}
        >
          <label>
            {editing ? "合集新名称" : "合集名称"}
            <input
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：假期想玩的游戏"
            />
          </label>
          <button disabled={busy || !name.trim()} className="primary">
            {editing ? "保存名称" : "创建合集"}
          </button>
          {editing && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setName("");
                setEditing(null);
              }}
            >
              取消
            </button>
          )}
        </form>
        {collections.map((c) => (
          <div className="collection-row" key={c.id}>
            <button
              className="collection-link"
              onClick={() => browse({ collection: { id: c.id, name: c.name } })}
            >
              <strong>{c.name}</strong>
              <span>{c.count} 款作品 →</span>
            </button>
            {onPick && (
              <button
                disabled={busy || !c.count}
                aria-label={"从合集「" + c.name + "」挑一款"}
                onClick={() => onPick(c.id)}
              >
                去挑一款
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => {
                setEditing(c.id);
                setName(c.name);
              }}
            >
              改名
            </button>
            <button
              disabled={busy}
              onClick={() => {
                if (confirm("删除合集「" + c.name + "」？合集中的作品会保留在游戏库。"))
                  void change(() => api("collections/" + c.id, "DELETE"));
              }}
            >
              删除合集
            </button>
          </div>
        ))}
      </section>
    </>
  );
}

export function GameCollections({
  gameId,
  changed,
}: {
  gameId: string;
  changed: () => Promise<void>;
}) {
  const [rows, setRows] = useState<CollectionSummary[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const path = "collections?game=" + encodeURIComponent(gameId);
  useEffect(() => {
    let current = true;
    void api<CollectionSummary[]>(path)
      .then((c) => {
        if (current) setRows(c);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [path]);
  async function toggle(c: CollectionSummary) {
    setBusy(true);
    setError("");
    try {
      await api(
        "collections/" + c.id + "/games/" + encodeURIComponent(gameId),
        c.contains ? "DELETE" : "PUT",
      );
      setRows(await api<CollectionSummary[]>(path));
      await changed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h3>所属合集</h3>
      {rows.length ? (
        <div className="filter-choices">
          {rows.map((c) => (
            <button
              key={c.id}
              disabled={busy}
              aria-pressed={c.contains}
              className={c.contains ? "selected" : ""}
              onClick={() => void toggle(c)}
            >
              {c.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="muted">先到「收藏总览」创建合集，再来整理这款游戏。</p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
