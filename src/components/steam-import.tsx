"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client-api";
import type { SteamComparison } from "@/lib/steam-library-match";
import { sourceSeconds, type RetryPlan, type SteamSnapshot } from "@/lib/steam-import-domain";
import { effectiveSeconds } from "@/lib/domain";
import { SteamActivity } from "./steam-activity";

type ImportPreview = Extract<SteamComparison, { state: "listed" }> & {
  token: string;
  steamId: string;
  expiresAt: string;
  links: SteamSnapshot[];
  ignored: number[];
  retry: RetryPlan | null;
};
const duration = (seconds: number | null) =>
  seconds === null
    ? "未知"
    : (seconds / 60).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " 分钟";
export function SteamImport({
  configured,
  libraryRevision,
  onImported,
  onOpen,
}: {
  configured: boolean;
  libraryRevision: number;
  onImported: () => Promise<void>;
  onOpen: (id: string) => void;
}) {
  const [account, setAccount] = useState<{ steamId: string; verifiedAt: string } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [page, setPage] = useState(1),
    [search, setSearch] = useState("");
  const [localQuery, setLocalQuery] = useState(""),
    [local, setLocal] = useState<{ id: string; title: string }[]>([]);
  const [times, setTimes] = useState<Record<number, boolean>>({}),
    [changesOnly, setChangesOnly] = useState(false);
  const [activityRevision, setActivityRevision] = useState(0);
  const links = useMemo(() => new Map(preview?.links.map((l) => [l.appid, l])), [preview]);
  const ignored = useMemo(() => new Set(preview?.ignored), [preview]);
  const epoch = useRef(0);
  useEffect(() => {
    const current = ++epoch.current;
    setPreview(null);
    setSelected({});
    setTimes({});
    setBusy(false);
    setLocal([]);
    void api<{ account: typeof account }>("steam/account")
      .then((r) => {
        if (current === epoch.current) setAccount(r.account);
      })
      .catch((e) => {
        if (current === epoch.current) setError(e.message);
      });
    return () => {
      epoch.current++;
    };
  }, [libraryRevision]);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    const current = epoch.current;
    try {
      await work();
    } catch (e) {
      if (current === epoch.current) setError((e as Error).message);
    } finally {
      if (current === epoch.current) setBusy(false);
    }
  }
  async function loadPreview(retryId?: string) {
    const current = epoch.current;
    setPreview(null);
    setSelected({});
    setNotice("");
    setPage(1);
    setSearch("");
    setTimes({});
    setChangesOnly(false);
    setLocal([]);
    const result = await api<ImportPreview | { state: "no_visible_games" }>(
      "steam/import/preview",
      "POST",
      retryId ? { retryId } : {},
    );
    if (current !== epoch.current) return;
    if (result.state !== "listed") {
      setNotice(
        "Steam 没有返回可见游戏。OpenID 登录仅验证身份，不会授予私密库读取权限；请在 Steam「个人资料 → 编辑个人资料 → 隐私设置」将「我的个人资料」与「游戏详情」设为「公开」后再重新预览。",
      );
      return;
    }
    setPreview(result);
    if (result.retry) {
      const selections: Record<number, string> = {},
        updates: Record<number, boolean> = {};
      const targets = new Map<string, string>(),
        review: number[] = [];
      const items = new Map(result.items.map((i) => [i.appid, i])),
        linked = new Map(result.links.map((l) => [l.appid, l]));
      for (const c of result.retry.items) {
        const item = items.get(c.appid),
          link = linked.get(c.appid);
        if (result.retry.kind === "import" && item && !link && !result.ignored.includes(c.appid)) {
          if (c.gameId && c.targetTitle) {
            selections[c.appid] = c.gameId;
            targets.set(c.gameId, c.targetTitle);
            continue;
          }
          if (c.gameId === null && item.titleAvailable) {
            selections[c.appid] = "new";
            continue;
          }
        }
        if (result.retry.kind === "playtime" && item && link) {
          const next = sourceSeconds(item.playtimeMinutes);
          if (
            next !== null &&
            (link.sourceTotalSeconds === null || next > link.sourceTotalSeconds)
          ) {
            updates[c.appid] = false;
            continue;
          }
        }
        review.push(c.appid);
      }
      setSelected(selections);
      setTimes(updates);
      setLocal([...targets].map(([id, title]) => ({ id, title })));
      setNotice(
        "已重新读取 Steam 清单，请核对后确认。" +
          (review.length ? "下列 AppID 需重新核对或选择目标：" + review.join("、") : ""),
      );
    }
  }
  const filtered =
    preview?.items.filter((g) => {
      const l = links.get(g.appid),
        next = sourceSeconds(g.playtimeMinutes);
      return (
        (!changesOnly || (l && next !== null && next !== l.sourceTotalSeconds)) &&
        (!search || `${g.appid} ${g.title}`.toLowerCase().includes(search.toLowerCase()))
      );
    }) ?? [];
  const pages = Math.max(1, Math.ceil(filtered.length / 12));
  const choices = Object.entries(selected)
    .filter(([, value]) => value !== "")
    .map(([appid, value]) => ({ appid: Number(appid), gameId: value === "new" ? null : value }));
  const timeChoices = Object.entries(times).map(([id, acceptDecrease]) => ({
    appid: Number(id),
    acceptDecrease,
  }));
  async function submit(work: () => Promise<void>) {
    try {
      await work();
    } finally {
      setActivityRevision((n) => n + 1);
    }
  }
  return (
    <>
      <section className="panel steam-preview" aria-label="Steam 确认导入">
        <h2>Steam 账号与确认导入</h2>
        <p>
          先在 Steam 官方页面验证账号，再选择导入项目。名称候选不会自动合并；每项会新增一份 Steam
          拥有记录，不覆盖原记录、评分、备注或手动锁定。已关联 AppID 重复提交不更新时长。
        </p>
        <p>当前账号：{account ? account.steamId + "（已验证）" : "尚未连接"}</p>
        <div className="filter-choices">
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const r = await api<{ url: string }>("steam/account/start", "POST", {});
                window.location.assign(r.url);
              })
            }
          >
            {account ? "重新验证 / 更换 Steam 账号" : "通过 Steam 官方登录连接"}
          </button>
          {account && (
            <>
              <button
                disabled={busy}
                onClick={() => {
                  if (confirm("解除 Steam 连接？已导入的作品和拥有记录将保留。"))
                    void run(async () => {
                      await api("steam/account", "DELETE");
                      setAccount(null);
                      setPreview(null);
                      setSelected({});
                      setNotice("已解除连接，导入资料已保留。");
                    });
                }}
              >
                解除连接
              </button>
              <button
                className="primary"
                disabled={busy || !configured}
                onClick={() => void run(loadPreview)}
              >
                预览已验证账号的导入清单
              </button>
            </>
          )}
        </div>
        {!configured && <p>导入预览需要服务器配置 STEAM_WEB_API_KEY。</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {preview && (
          <>
            <p>
              账号 {preview.steamId} · 清单有效期 10 分钟 · 已选 {choices.length} 项（每批最多 100
              项）。首次新增的 Steam 拥有记录采用本次来源时长，获取方式为「未确认」。
            </p>
            <p className="muted">
              Steam 仅提供可见 AppID、标题与累计时长；0
              分钟可能表示未游玩或已在隐私设置中单独隐藏游戏时间，购买渠道细分、版本/DLC
              与订阅状态不会由接口返回。
            </p>
            <label>
              搜索导入清单
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={changesOnly}
                onChange={(e) => {
                  setChangesOnly(e.target.checked);
                  setPage(1);
                }}
              />
              只看来源时长变化
            </label>
            <form
              className="steam-preview-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const current = epoch.current;
                  const r = await api<{ items: { id: string; title: string }[] }>(
                    "games?q=" + encodeURIComponent(localQuery),
                  );
                  if (current === epoch.current)
                    setLocal((previous) => [
                      ...new Map(
                        [
                          ...previous.filter((game) => Object.values(selected).includes(game.id)),
                          ...r.items,
                        ].map((game) => [game.id, game]),
                      ).values(),
                    ]);
                });
              }}
            >
              <label>
                查找其他已有作品
                <input
                  value={localQuery}
                  onChange={(e) => setLocalQuery(e.target.value)}
                  maxLength={500}
                />
              </label>
              <button disabled={busy || !localQuery.trim()}>查找本人作品</button>
            </form>
            {!!local.length && (
              <p>
                可选 {local.length} 个作品（含此前已选目标）；每次搜索最多返回 24
                项，请用更具体的名称缩小范围。选择后可查看目标详情。
              </p>
            )}
            <ul className="steam-preview-results" aria-label="Steam 导入清单">
              {filtered.slice((page - 1) * 12, page * 12).map((game) => {
                const link = links.get(game.appid),
                  next = sourceSeconds(game.playtimeMinutes);
                const decrease =
                  !!link &&
                  link.sourceTotalSeconds !== null &&
                  next !== null &&
                  next < link.sourceTotalSeconds;
                const targets = new Map(
                  game.match.candidates.map((c) => [
                    c.gameId,
                    `${c.localizedTitle || c.title} · ${c.platforms.join(" / ") || "无拥有版本"} · ${c.gameId}`,
                  ]),
                );
                local.forEach((g) => {
                  if (!targets.has(g.id)) targets.set(g.id, `${g.title} · ${g.id}`);
                });
                return (
                  <li key={game.appid}>
                    <strong>{game.title}</strong>
                    <small>
                      AppID {game.appid} ·{" "}
                      {game.playtimeMinutes === null ? "时长未知" : game.playtimeMinutes + " 分钟"}
                    </small>
                    {link ? (
                      <>
                        <button disabled={busy} onClick={() => onOpen(link.gameId)}>
                          已关联 · 查看作品
                        </button>
                        {next === null ? (
                          <small>
                            本次来源时长未知，保留原值 {duration(link.sourceTotalSeconds)}。
                          </small>
                        ) : next === link.sourceTotalSeconds ? (
                          <small>来源时长已是最新。</small>
                        ) : (
                          <div className="time-change">
                            <strong>
                              来源累计时长　{duration(link.sourceTotalSeconds)} → {duration(next)}
                            </strong>
                            <p>
                              确认后的个人显示时长为{" "}
                              {duration(effectiveSeconds({ ...link, sourceTotalSeconds: next }))}
                              {link.manualTotalOverride !== null &&
                                "（已设置手动总时长）"}，含补记 {duration(link.manualExtraSeconds)}
                              。
                            </p>
                            <label className="check">
                              <input
                                type="checkbox"
                                disabled={busy}
                                checked={Object.hasOwn(times, game.appid)}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setTimes((previous) => {
                                    const updated = { ...previous };
                                    if (checked) updated[game.appid] = decrease;
                                    else delete updated[game.appid];
                                    return updated;
                                  });
                                }}
                              />
                              {decrease ? "确认接受来源时长下降" : "选择此时长更新"} · {game.appid}
                            </label>
                          </div>
                        )}
                      </>
                    ) : ignored.has(game.appid) ? (
                      <p>已忽略。可在下方「已忽略的 Steam 游戏」中解除，再重新预览。</p>
                    ) : (
                      <>
                        <label>
                          导入方式 · {game.appid}
                          <select
                            disabled={busy}
                            value={selected[game.appid] ?? ""}
                            onChange={(e) =>
                              setSelected({ ...selected, [game.appid]: e.target.value })
                            }
                          >
                            <option value="">不导入</option>
                            {game.titleAvailable && (
                              <option value="new">新建作品与 Steam 拥有记录</option>
                            )}
                            {[...targets].map(([id, title]) => (
                              <option key={id} value={id}>
                                关联已有作品：{title}
                              </option>
                            ))}
                          </select>
                        </label>
                        {selected[game.appid] && selected[game.appid] !== "new" && (
                          <button disabled={busy} onClick={() => onOpen(selected[game.appid])}>
                            查看所选本地作品
                          </button>
                        )}
                        {!game.titleAvailable && <p>缺少标题，请查找并选择本人已有作品。</p>}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            {!filtered.length && <p>没有符合条件的项目。</p>}
            <nav className="pagination" aria-label="Steam 导入分页">
              <span>
                第 {page} / {pages} 页
              </span>
              <div>
                <button disabled={busy || page <= 1} onClick={() => setPage(page - 1)}>
                  上一页
                </button>
                <button disabled={busy || page >= pages} onClick={() => setPage(page + 1)}>
                  下一页
                </button>
              </div>
            </nav>
            <button
              className="primary"
              disabled={busy || !choices.length || choices.length > 100}
              onClick={() => {
                if (
                  confirm(
                    `确认导入所选 ${choices.length} 项？其中 ${choices.filter((c) => !c.gameId).length} 项新建作品，其余关联已有作品。每项新增独立 Steam 拥有记录；同名不保证同一作品，请确认选择。`,
                  )
                )
                  void run(() =>
                    submit(async () => {
                      const r = await api<{ created: number; duplicate: number }>(
                        "steam/import",
                        "POST",
                        { token: preview.token, confirmed: true, choices },
                      );
                      setPreview(null);
                      setSelected({});
                      setNotice(
                        `导入完成：新增 ${r.created} 份 Steam 拥有记录，跳过 ${r.duplicate} 项已有关联。`,
                      );
                      await onImported();
                    }),
                  );
              }}
            >
              确认导入所选项目（{choices.length}）
            </button>
            <button
              disabled={busy || !timeChoices.length || timeChoices.length > 100}
              onClick={() => {
                if (
                  confirm(
                    `确认更新 ${timeChoices.length} 项来源时长？其中 ${timeChoices.filter((c) => c.acceptDecrease).length} 项接受下降修正。`,
                  )
                )
                  void run(() =>
                    submit(async () => {
                      const r = await api<{ updated: number; duplicate: number }>(
                        "steam/playtime",
                        "POST",
                        { token: preview.token, confirmed: true, choices: timeChoices },
                      );
                      setPreview(null);
                      setTimes({});
                      setNotice(`已更新 ${r.updated} 项来源时长，跳过 ${r.duplicate} 项。`);
                      await onImported();
                    }),
                  );
              }}
            >
              确认更新来源时长（{timeChoices.length}）
            </button>
          </>
        )}
      </section>
      <SteamActivity
        revision={activityRevision + libraryRevision}
        account={account?.steamId}
        busy={busy}
        onRetry={(id) =>
          void run(async () => {
            await loadPreview(id);
            document
              .querySelector('[aria-label="Steam 确认导入"]')
              ?.scrollIntoView({ block: "start" });
          })
        }
        onUndo={(id) =>
          void run(async () => {
            await api("steam/ignores/" + encodeURIComponent(id), "DELETE");
            setPreview(null);
            setSelected({});
            setTimes({});
            setActivityRevision((n) => n + 1);
            setNotice("已解除忽略。重新预览后可主动导入此游戏。");
          })
        }
      />
    </>
  );
}
