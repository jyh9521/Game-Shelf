"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { statusLabels } from "@/lib/domain";
import type { QueueGame } from "@/lib/play-queue";
import { SourceLink } from "./metadata-lookup";

function Poster({ game }: { game: QueueGame }) {
  return (
    <div className={"cover tone-" + (game.title.length % 5)}>
      <span aria-hidden="true">{game.title.slice(0, 2)}</span>
      {game.coverUrl && (
        <img
          src={game.coverUrl}
          alt={game.title + " 封面"}
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
    </div>
  );
}

export function PlayPicker({
  demoGames,
  revision = 0,
  initialCollection,
  onStarted,
  onOpen,
}: {
  demoGames?: QueueGame[];
  revision?: number;
  initialCollection?: string;
  onStarted?: () => Promise<void>;
  onOpen?: (id: string) => void;
}) {
  const [games, setGames] = useState<QueueGame[]>(demoGames ?? []);
  const [ready, setReady] = useState(Boolean(demoGames)),
    [busy, setBusy] = useState(false);
  const [platform, setPlatform] = useState(""),
    [status, setStatus] = useState(""),
    [favorites, setFavorites] = useState(false);
  const [collection, setCollection] = useState(initialCollection ?? "");
  const [seen, setSeen] = useState<string[]>([]),
    [picked, setPicked] = useState<string | null>(null);
  const [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (initialCollection !== undefined) {
      setCollection(initialCollection);
      setSeen([]);
      setPicked(null);
      setNotice("");
    }
  }, [initialCollection]);
  useEffect(() => {
    if (demoGames) return;
    let current = true;
    void api<QueueGame[]>("play-queue")
      .then((rows) => {
        if (current) {
          setGames(rows);
          setReady(true);
          setError("");
        }
      })
      .catch((e) => {
        if (current) {
          setError(e.message);
          setReady(true);
        }
      });
    return () => {
      current = false;
    };
  }, [demoGames, revision, refresh]);
  const platforms = [
    ...new Map(games.flatMap((g) => g.platforms).map((p) => [p.id, p.name])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const collections = [
    ...new Map(games.flatMap((g) => g.collections ?? []).map((c) => [c.id, c.name])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const pool = games.filter(
    (g) =>
      (!status || g.status === status) &&
      (!favorites || g.favorite) &&
      (!platform || g.platforms.some((p) => p.id === platform)) &&
      (!collection || g.collections?.some((c) => c.id === collection)),
  );
  const seenIds = new Set(seen),
    remaining = pool.filter((g) => !seenIds.has(g.id));
  const game = pool.find((g) => g.id === picked);
  function resetRound() {
    setSeen([]);
    setPicked(null);
    setNotice("");
  }
  function draw() {
    const choices = remaining.length ? remaining : pool;
    if (!choices.length) return;
    const next = choices[Math.floor(Math.random() * choices.length)];
    setSeen(remaining.length ? [...seen, next.id] : [next.id]);
    setPicked(next.id);
    setNotice("");
  }
  async function start() {
    if (!game) return;
    setBusy(true);
    setError("");
    try {
      if (!demoGames)
        await api("play-queue/start", "POST", {
          gameId: game.id,
          ...(platform ? { platformId: platform } : {}),
        });
      setGames((rows) => rows.filter((g) => g.id !== game.id));
      setPicked(null);
      setNotice("「" + game.title + "」已标记为游玩中。");
      await onStarted?.();
    } catch (e) {
      setError((e as Error).message);
      setRefresh((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  const preview = game ? [game] : pool.slice(0, 3);
  return (
    <section className="picker" aria-label="下一款玩什么">
      <header className="page-heading">
        <div>
          <h1>下一款玩什么？</h1>
          <p>
            {demoGames
              ? "用四款虚构游戏试一轮。刷新即可还原演示收藏。"
              : "从有可用版本的待玩和未游玩作品中挑选，同一轮每款只出现一次。"}
          </p>
        </div>
        {demoGames && (
          <button
            disabled={busy}
            onClick={() => {
              setGames(demoGames);
              setPlatform("");
              setStatus("");
              setFavorites(false);
              setCollection("");
              resetRound();
            }}
          >
            重置演示
          </button>
        )}
      </header>
      <div className="picker-filters">
        <label>
          游玩平台
          <select
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value);
              resetRound();
            }}
          >
            <option value="">全部平台</option>
            {platforms.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            {platform && !platforms.some(([id]) => id === platform) && (
              <option value={platform}>{platform}</option>
            )}
          </select>
        </label>
        <label>
          候选状态
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              resetRound();
            }}
          >
            <option value="">待游玩与未游玩</option>
            <option value="BACKLOG">待游玩</option>
            <option value="UNPLAYED">未游玩</option>
          </select>
        </label>
        {(collections.length > 0 || Boolean(collection)) && (
          <label>
            所属合集
            <select
              value={collection}
              onChange={(e) => {
                setCollection(e.target.value);
                resetRound();
              }}
            >
              <option value="">全部合集</option>
              {collections.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
              {collection && !collections.some(([id]) => id === collection) && (
                <option value={collection}>所选合集</option>
              )}
            </select>
          </label>
        )}
        <button
          aria-pressed={favorites}
          className={favorites ? "selected" : ""}
          onClick={() => {
            setFavorites(!favorites);
            resetRound();
          }}
        >
          ★ 只挑已收藏
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="banner success" role="status">
          {notice}
        </p>
      )}
      {!ready ? (
        <p role="status">正在读取候选作品…</p>
      ) : pool.length ? (
        <div className="pick-stage">
          <div className={"pick-posters" + (game ? " single" : "")}>
            {preview.map((g) => (
              <div className="pick-poster" key={g.id}>
                <Poster game={g} />
              </div>
            ))}
          </div>
          <div className="pick-decision" aria-live="polite">
            <small>
              {pool.length} 款符合条件 · 本轮剩余 {remaining.length} 款
            </small>
            <h2>{game ? game.title : "从收藏里挑一款"}</h2>
            {game ? (
              <>
                <p>
                  {[
                    game.genre || "未分类",
                    statusLabels[game.status as keyof typeof statusLabels],
                    ...(game.favorite ? ["已收藏"] : []),
                  ].join(" · ")}
                </p>
                <p>可玩平台　{game.platforms.map((p) => p.name).join(" / ")}</p>
                {!!game.collections?.length && (
                  <p>所属合集　{game.collections.map((c) => c.name).join(" · ")}</p>
                )}
                {game.rawgAttributed && (
                  <small>
                    资料来源　
                    <SourceLink provider="rawg" />
                  </small>
                )}
              </>
            ) : (
              <p>
                {platform
                  ? platforms.find(([id]) => id === platform)?.[1] + " 平台可玩。"
                  : "每款都有至少一份当前有效的拥有记录。"}
                抽取后可直接加入游玩中清单。
              </p>
            )}
            <div className="picker-actions">
              <button className={game ? "" : "primary"} disabled={busy} onClick={draw}>
                {!remaining.length ? "重新抽一轮" : game ? "换一款" : "挑一款游戏"}
              </button>
              {game && (
                <button className="primary" disabled={busy} onClick={() => void start()}>
                  标记为游玩中
                </button>
              )}
              {game && onOpen && (
                <button disabled={busy} onClick={() => onOpen(game.id)}>
                  查看详情
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="empty">
          <h2>当前没有符合条件的作品</h2>
          <p>放宽筛选，或为待玩作品登记有效的拥有版本。</p>
          {(platform || status || favorites || collection) && (
            <button
              onClick={() => {
                setPlatform("");
                setStatus("");
                setFavorites(false);
                setCollection("");
                resetRound();
              }}
            >
              清除挑选条件
            </button>
          )}
          {!demoGames && <a href="/demo">试用演示收藏</a>}
        </div>
      )}
    </section>
  );
}
