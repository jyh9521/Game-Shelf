"use client";
import { useCallback, useEffect, useState, useRef } from "react";
import {
  librarySorts,
  librarySortLabels,
  libraryRatings,
  ratingLabels,
  type LibraryFilterOptions,
} from "@/lib/library-query";
import packageInfo from "../../package.json";
import { api } from "@/lib/client-api";
import { GameRelations } from "./game-relations";
import { GameEditor } from "./game-editor";
import { PlayJournalView } from "./play-journal";
import { PlayTimeline } from "./play-timeline";
import { GameShowcase } from "./game-showcase";
import { BatchBar } from "./batch-bar";
import { WishlistView } from "./wishlist";
import { BlogImport } from "./blog-import";
import { wishPriorityLabels } from "@/lib/wishlist-labels";
import { FieldHistory } from "./field-history";
import { SourceLink } from "./metadata-lookup";
import { PlatformManager, type PlatformEntry } from "./platform-manager";
import { SteamLibraryPreview } from "./steam-preview";
import { Overview, GameCollections, type BrowseFilter } from "./collection-overview";
import { PlayPicker } from "./play-picker";
import {
  effectiveSeconds,
  statuses,
  mediaTypes,
  acquisitions,
  accessStatuses,
  currencies,
  valueLabels,
  currencyDigits,
  formatPrice,
  parsePrice,
  formatScore,
  hltbKeys,
  hltbLabels,
  type Screenshot,
  type StoreLink,
} from "@/lib/domain";
import type { Metadata, MetadataField, Selection } from "@/lib/metadata-domain";
type Catalog = {
  platforms: PlatformEntry[];
  stores: { id: string; name: string }[];
  canManagePlatforms: boolean;
  steamPreview: { configured: boolean } | null;
  descriptionTranslation: { configured: boolean } | null;
};
const emptyCatalog: Catalog = {
  platforms: [],
  stores: [],
  canManagePlatforms: false,
  steamPreview: null,
  descriptionTranslation: null,
};
const viewLabels = {
  library: "游戏库",
  overview: "收藏总览",
  picker: "下一款玩什么",
  journal: "游玩历程",
  wishlist: "愿望单",
  platforms: "平台管理",
  backup: "备份与恢复",
  steam: "Steam 预览",
};
type ContentEditor = {
  id: string;
  platformId: string;
  releaseDate: string;
  region: string;
  edition: string;
};
type Profile = {
  status: string;
  rating: number | null;
  hltbUrl: string;
  hltbMain: number | null;
  hltbExtras: number | null;
  hltbComplete: number | null;
  favorite: boolean;
  memo: string;
  wishlist: boolean;
  wishPriority: number;
  screenshots?: Screenshot[];
  storeLinks?: StoreLink[];
  availability?: string;
  overridesJson: string;
};
type Item = {
  id: string;
  storeId: string | null;
  mediaType: string;
  acquisitionType: string;
  accessStatus: string;
  manualTotalOverride: number | null;
  sourceTotalSeconds: number | null;
  manualExtraSeconds: number;
  priceMinor: number | null;
  currency: string;
  acquiredAt: string;
  store: { name: string } | null;
  steamLinks?: { id: string }[];
};
type Game = Metadata & {
  id: string;
  metadataRevision: number;
  rawgAttributed: boolean;
  profiles: Profile[];
  releases: {
    id: string;
    releaseDate: string;
    region: string;
    platform: { id: string; name: string };
    contents: { id: string; item: Item; edition: { name: string } | null }[];
  }[];
};
type BackupPreview = {
  steamLinks: number;
  steamIgnores: number;
  collections: number;
  games: number;
  items: number;
  relations: number;
  relationHistory: number;
  fieldHistory: number;
  migratedFrom: number | null;
  empty: boolean;
};
const labels = valueLabels;
function Options({ values }: { values: readonly string[] }) {
  return (
    <>
      {values.map((v) => (
        <option key={v} value={v}>
          {labels[v] ?? v}
        </option>
      ))}
    </>
  );
}
function Cover({ game }: { game: Game }) {
  return (
    <div className={`cover tone-${game.title.length % 5}`}>
      {game.coverUrl ? (
        <img
          src={game.coverUrl}
          alt={`${game.title} 封面`}
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      ) : null}
      <span aria-hidden="true">{game.title.slice(0, 2)}</span>
      <small>GAMESHELF ARCHIVE</small>
    </div>
  );
}
function OwnershipFields({ catalog }: { catalog: Catalog }) {
  return (
    <div className="form-grid">
      <label>
        发行平台
        <select name="platformId" required>
          {catalog.platforms.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        商店 / 渠道
        <select name="storeId">
          <option value="">未指定</option>
          {catalog.stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        载体
        <select name="mediaType" defaultValue="DIGITAL">
          <Options values={mediaTypes} />
        </select>
      </label>
      <label>
        获取方式
        <select name="acquisitionType" defaultValue="PURCHASE">
          <Options values={acquisitions} />
        </select>
      </label>
      <label>
        访问状态
        <select name="accessStatus" defaultValue="ACTIVE">
          <Options values={accessStatuses} />
        </select>
      </label>
      <label>
        个人总时长（小时）
        <input
          name="hours"
          type="number"
          min="0"
          max="596523"
          step="0.01"
          placeholder="留空表示未知"
        />
      </label>
      <label>
        发行日期
        <input name="releaseDate" placeholder="2023 / 2023-03 / 2023-03-24" maxLength={10} />
      </label>
      <label>
        Edition / 配置
        <input name="edition" placeholder="如 Deluxe；未知留空" maxLength={120} />
      </label>
      <label>
        地区
        <input name="region" placeholder="如日本 / 全球" maxLength={80} />
      </label>
      <PriceFields />
    </div>
  );
}
function PriceFields({ item }: { item?: Item }) {
  const currency = item?.currency || "CNY";
  return (
    <>
      <label>
        购入价格
        <input
          name="price"
          inputMode="decimal"
          placeholder="留空表示未记录"
          defaultValue={
            item?.priceMinor == null
              ? ""
              : (item.priceMinor / 10 ** currencyDigits(currency)).toFixed(currencyDigits(currency))
          }
        />
      </label>
      <label>
        币种
        <select name="currency" defaultValue={currency}>
          {currencies.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        购入日期
        <input
          name="acquiredAt"
          placeholder="2024 / 2024-05 / 2024-05-20"
          maxLength={10}
          defaultValue={item?.acquiredAt ?? ""}
        />
      </label>
    </>
  );
}
function priceFrom(f: FormData) {
  const currency = String(f.get("currency") ?? "");
  const priceMinor = parsePrice(String(f.get("price") ?? ""), currency);
  return {
    priceMinor,
    currency: priceMinor === null ? "" : currency,
    acquiredAt: String(f.get("acquiredAt") ?? "").trim(),
  };
}
function ownershipFrom(f: FormData) {
  const val = (k: string) => String(f.get(k) ?? "");
  return {
    platformId: val("platformId"),
    storeId: val("storeId") || null,
    mediaType: val("mediaType"),
    acquisitionType: val("acquisitionType"),
    accessStatus: val("accessStatus"),
    manualTotalOverride: val("hours") === "" ? null : Math.round(Number(val("hours")) * 3600),
    manualExtraSeconds: 0,
    ...priceFrom(f),
    releaseDate: val("releaseDate"),
    edition: val("edition"),
    region: val("region"),
  };
}
export default function Shelf() {
  const [auth, setAuth] = useState<{
    initialized: boolean;
    user: { username: string } | null;
  } | null>(null);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [catalog, setCatalog] = useState<Catalog>(emptyCatalog);
  const [view, setView] = useState<keyof typeof viewLabels>("library");
  const [games, setGames] = useState<Game[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [q, setQ] = useState("");
  const [platform, setPlatform] = useState("");
  const [store, setStore] = useState("");
  const [status, setStatus] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [rating, setRating] = useState("");
  const [genre, setGenre] = useState("");
  const [unclassified, setUnclassified] = useState(false);
  const [year, setYear] = useState("");
  const [filterOptions, setFilterOptions] = useState<LibraryFilterOptions>({
    genres: [],
    years: [],
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [editor, setEditor] = useState<Game | "new" | "wish" | null>(null);
  const [detail, setDetail] = useState<Game | null>(null);
  const [itemEditor, setItemEditor] = useState<Item | null>(null);
  const [contentEditor, setContentEditor] = useState<ContentEditor | null>(null);
  const [mediaType, setMediaType] = useState("");
  const [acquisitionType, setAcquisitionType] = useState("");
  const [accessStatus, setAccessStatus] = useState("");
  const [sort, setSort] = useState<(typeof librarySorts)[number]>("added_desc");
  const [backup, setBackup] = useState<unknown>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const requestId = useRef(0);
  const [libraryRevision, setLibraryRevision] = useState(0);
  const [collection, setCollection] = useState<BrowseFilter["collection"]>();
  const [pickerCollection, setPickerCollection] = useState("");
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [removal, setRemoval] = useState<{ game: Game; item?: Item } | null>(null);
  const refreshAuth = () =>
    api<typeof auth & {}>("auth/status")
      .then(setAuth)
      .catch((e) => setError(e.message));
  useEffect(() => {
    void refreshAuth();
  }, []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;
      if (contentEditor) setContentEditor(null);
      else if (itemEditor) setItemEditor(null);
      else if (removal) setRemoval(null);
      else if (editor) setEditor(null);
      else if (detail) setDetail(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, contentEditor, itemEditor, removal, editor, detail]);
  const reload = useCallback(
    async (invalidateSteam = false) => {
      if (!auth?.user) return;
      const activeRequest = ++requestId.current;
      setLoading(true);
      try {
        const data = await api<{
          items: Game[];
          total: number;
          page: number;
          pages: number;
          filters: LibraryFilterOptions;
        }>(
          `games?${new URLSearchParams({ q, platform, store, status, rating, genre, collection: collection?.id ?? "", unclassified: String(unclassified), year, favorite: String(favorite), mediaType, acquisitionType, accessStatus, sort, page: String(page) })}`,
        );
        if (activeRequest !== requestId.current) return;
        setGames(data.items);
        setTotal(data.total);
        setPages(data.pages);
        setFilterOptions(data.filters);
        if (invalidateSteam) setLibraryRevision((n) => n + 1);
        setError("");
        if (page > data.pages) setPage(data.pages);
      } catch (e) {
        if (activeRequest === requestId.current) setError((e as Error).message);
      } finally {
        if (activeRequest === requestId.current) setLoading(false);
      }
    },
    [
      auth,
      q,
      collection,
      platform,
      store,
      status,
      rating,
      genre,
      unclassified,
      year,
      favorite,
      mediaType,
      acquisitionType,
      accessStatus,
      sort,
      page,
    ],
  );
  useEffect(() => {
    if (auth?.user) {
      api<Catalog>("catalog")
        .then(setCatalog)
        .catch((e) => setError(e.message));
    }
  }, [auth]);
  useEffect(() => {
    const timer = setTimeout(() => void reload(), 220);
    return () => clearTimeout(timer);
  }, [reload]);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function authenticate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await run(async () => {
      if (!auth?.initialized && password !== passwordConfirm) throw new Error("两次密码输入不一致");
      await api(auth?.initialized ? "auth/login" : "auth/setup", "POST", {
        username: f.get("username"),
        password: f.get("password"),
        ...(!auth?.initialized ? { setupToken, passwordConfirm } : {}),
      });
      setPassword("");
      setPasswordConfirm("");
      setSetupToken("");
      await refreshAuth();
    });
  }
  async function save(f: FormData, candidates: Selection[], manualFields: MetadataField[]) {
    if (!editor) return;
    await run(async () => {
      const data = {
        title: f.get("title"),
        originalTitle: f.get("originalTitle"),
        localizedTitle: f.get("localizedTitle"),
        description: f.get("description"),
        developer: f.get("developer"),
        publisher: f.get("publisher"),
        genre: f.get("genre"),
        coverUrl: f.get("coverUrl"),
        status: f.get("status"),
        rating: String(f.get("rating") ?? "").trim() === "" ? null : Number(f.get("rating")),
        favorite: f.get("favorite") === "on",
        memo: f.get("memo"),
        hltbUrl: String(f.get("hltbUrl") ?? "").trim(),
        ...Object.fromEntries(
          hltbKeys.map((k) => {
            const v = String(f.get(k) ?? "").trim();
            return [k, v === "" ? null : Number(v)];
          }),
        ),
      };
      await api(
        typeof editor === "string" ? "games" : `games/${editor.id}`,
        typeof editor === "string" ? "POST" : "PUT",
        {
          ...data,
          candidates,
          manualFields,
          ...(editor === "wish"
            ? { wishlist: true, wishPriority: Number(f.get("wishPriority")) }
            : editor === "new"
              ? { ownership: ownershipFrom(f) }
              : { revision: editor.metadataRevision }),
        },
      );
      setEditor(null);
      setDetail(null);
      await reload(true);
      setNotice("已保存，手动填写的资料已受到覆盖保护。");
    });
  }
  async function deleteRecord(game: Game, item?: Item, ignore = false) {
    await run(async () => {
      const path = item ? "items/" + item.id : "games/" + game.id;
      await api(path + (ignore ? "?ignoreSteam=true" : ""), "DELETE");
      setRemoval(null);
      setDetail(item ? await api<Game>("games/" + game.id) : null);
      await reload(true);
      setNotice(
        ignore
          ? "已删除，对应的 Steam 游戏已加入忽略清单。"
          : item
            ? "拥有记录已删除。"
            : "游戏已删除。",
      );
    });
  }
  function remove(game: Game, item?: Item) {
    const linked = item
      ? item.steamLinks?.length
      : game.releases.some((r) => r.contents.some((c) => c.item.steamLinks?.length));
    if (linked) {
      setRemoval({ game, item });
      return;
    }
    if (
      confirm(
        item
          ? "删除这份拥有记录？作品与个人档案仍保留。"
          : `删除「${game.title}」及其拥有记录、个人状态、备注、作品关系与字段历史？请先备份重要数据。`,
      )
    )
      void deleteRecord(game, item);
  }
  function switchView(next: keyof typeof viewLabels) {
    setView(next);
    window.scrollTo?.({ top: 0 });
  }
  function browse(filter: BrowseFilter = {}) {
    setPlatform(filter.platform ?? "");
    setStatus(filter.status ?? "");
    setCollection(filter.collection);
    setQ("");
    setStore("");
    setRating("");
    setGenre("");
    setUnclassified(false);
    setYear("");
    setFavorite(false);
    setMediaType("");
    setAcquisitionType("");
    setAccessStatus("");
    setSort("added_desc");
    setPage(1);
    switchView("library");
    setNotice("");
    setError("");
  }
  async function readBackup(file: File) {
    if (file.size > 10 * 1024 * 1024) {
      setError("备份超过 10 MiB，当前版本不支持该文件大小。");
      return;
    }
    setBackup(null);
    setPreview(null);
    await run(async () => {
      const b = JSON.parse(await file.text());
      const p = await api<BackupPreview>("backup/preview", "POST", b);
      setBackup(b);
      setPreview(p);
    });
  }
  async function platformChanged(oldId: string | null, nextId: string | null, message: string) {
    setCatalog(await api<Catalog>("catalog"));
    if (oldId && platform === oldId && nextId !== oldId) {
      setPlatform(nextId ?? "");
      setPage(1);
    } else await reload(true);
    setNotice(message);
  }
  async function logout() {
    await run(async () => {
      await api("auth/logout", "POST", {});
      setRemoval(null);
      setCollection(undefined);
      setPickerCollection("");
      requestId.current++;
      setDetail(null);
      setEditor(null);
      setItemEditor(null);
      setContentEditor(null);
      setBackup(null);
      setPreview(null);
      setGames([]);
      setLoading(false);
      setCatalog(emptyCatalog);
      setFilterOptions({ genres: [], years: [] });
      setTotal(0);
      setPage(1);
      setPages(1);
      setQ("");
      setPlatform("");
      setStore("");
      setStatus("");
      setFavorite(false);
      setRating("");
      setGenre("");
      setUnclassified(false);
      setYear("");
      setMediaType("");
      setAcquisitionType("");
      setAccessStatus("");
      setSort("added_desc");
      setView("library");
      await refreshAuth();
    });
  }
  if (!auth)
    return (
      <main className="auth-page">
        <div className="auth-card">
          <h1>GameShelf</h1>
          <p>正在连接你的游戏库…</p>
          {error && <p role="alert">{error}</p>}
        </div>
      </main>
    );
  if (!auth.user)
    return (
      <main className="auth-page">
        <div className="auth-card">
          <span className="eyebrow">YOUR PERSONAL GAME ARCHIVE</span>
          <h1>
            GameShelf<span>®</span>
          </h1>
          <p>收藏每一次冒险。数据留在自己的服务器。</p>
          <form onSubmit={authenticate}>
            <h2>{auth.initialized ? "欢迎回来" : "建立你的游戏库"}</h2>
            <label>
              管理员用户名
              <input name="username" required maxLength={64} autoComplete="username" />
            </label>
            <label>
              密码
              <input
                name="password"
                type="password"
                required
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={auth.initialized ? "current-password" : "new-password"}
              />
            </label>
            {!auth.initialized && (
              <>
                <label>
                  再次输入密码
                  <input
                    name="passwordConfirm"
                    type="password"
                    required
                    maxLength={128}
                    value={passwordConfirm}
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                    autoComplete="new-password"
                    aria-invalid={!!passwordConfirm && password !== passwordConfirm}
                  />
                </label>
                {passwordConfirm && password !== passwordConfirm && (
                  <p className="error" role="alert">
                    两次密码输入不一致
                  </p>
                )}
                <label htmlFor="setup-token">首次设置验证码</label>
                <div>
                  <input
                    id="setup-token"
                    name="setupToken"
                    type="password"
                    required
                    maxLength={256}
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <small>
                  本地开发填写 .env 中的 SETUP_TOKEN，容器部署填写数据目录的 setup-token。
                </small>
              </>
            )}
            {notice && <p role="status">{notice}</p>}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              className="primary"
              disabled={
                busy || (!auth.initialized && (!passwordConfirm || password !== passwordConfirm))
              }
            >
              {busy ? "处理中…" : auth.initialized ? "登录游戏库" : "创建管理员"}
            </button>
          </form>
          <p>
            <a href="/demo">试用演示收藏 →</a>
          </p>
          <footer>SELF-HOSTED · SQLITE · MADE FOR YOUR COLLECTION</footer>
        </div>
      </main>
    );
  const activeFilterSummary = [
    platform && catalog.platforms.find((p) => p.id === platform)?.name,
    status && (labels[status] ?? status),
    favorite && "已收藏",
    rating && (ratingLabels[rating] ?? `${rating} 分段`),
    unclassified ? "未分类" : genre || null,
    year && (year === "unknown" ? "年份未知" : year),
  ].filter((v): v is string => Boolean(v));
  const hasAnyFilter = Boolean(
    collection ||
    q ||
    platform ||
    store ||
    status ||
    rating ||
    genre ||
    unclassified ||
    year ||
    favorite ||
    mediaType ||
    acquisitionType ||
    accessStatus,
  );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="wordmark">
          GameShelf<span>®</span>
        </div>
        <p className="sidebar-caption">个人游戏收藏管理</p>
        <div className="nav-heading">你的空间</div>
        <nav>
          <button
            className={view === "library" ? "active" : ""}
            onClick={() => switchView("library")}
          >
            <span>▦</span>游戏库
          </button>
          <button
            className={view === "overview" ? "active" : ""}
            onClick={() => switchView("overview")}
          >
            <span aria-hidden="true">▤</span>收藏总览
          </button>
          <button
            className={view === "picker" ? "active" : ""}
            onClick={() => {
              setPickerCollection("");
              switchView("picker");
            }}
          >
            <span aria-hidden="true">✦</span>下一款玩什么
          </button>
          <button
            className={view === "journal" ? "active" : ""}
            onClick={() => switchView("journal")}
          >
            <span aria-hidden="true">✓</span>游玩历程
          </button>
          <button
            className={view === "wishlist" ? "active" : ""}
            onClick={() => switchView("wishlist")}
          >
            <span aria-hidden="true">☆</span>愿望单
          </button>
          <button
            className={view === "platforms" ? "active" : ""}
            onClick={() => switchView("platforms")}
          >
            <span>◇</span>平台管理
          </button>
          <button
            className={view === "backup" ? "active" : ""}
            onClick={() => switchView("backup")}
          >
            <span>↗</span>备份与恢复
          </button>
          {catalog.steamPreview && (
            <button
              className={view === "steam" ? "active" : ""}
              onClick={() => switchView("steam")}
            >
              <span aria-hidden="true">◎</span>Steam 预览
            </button>
          )}
        </nav>
        <div className="sidebar-note">
          <span className="live-dot" /> 自托管 · 数据由你掌握
          <p>
            核心库独立运行
            <br />
            Steam 支持确认导入与时长更新
          </p>
        </div>
        <div className="user-box">
          <span className="avatar">{auth.user.username.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{auth.user.username}</strong>
            <small>个人管理员</small>
          </div>
          <button
            title="退出登录"
            aria-label="退出登录"
            disabled={busy}
            onClick={() => void logout()}
          >
            ↪
          </button>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <span>
            个人空间 <b>/</b> {viewLabels[view]}
          </span>
          <span className="version">v{packageInfo.version} · 12 月发表预览</span>
        </header>
        {error && (
          <div className="banner error" role="alert">
            {error}
            <button onClick={() => setError("")}>×</button>
          </div>
        )}
        {notice && (
          <div className="banner success" role="status">
            {notice}
            <button onClick={() => setNotice("")}>×</button>
          </div>
        )}
        {view === "library" && (
          <>
            <section className="page-heading">
              <div>
                <span className="eyebrow">THE ADVENTURE CONTINUES</span>
                <h1>
                  每一款游戏，
                  <br className="mobile-only" />
                  都有自己的位置<span>.</span>
                </h1>
                <p>数字收藏、实体珍藏与游玩记录，在这里相遇。</p>
              </div>
              <button className="primary" onClick={() => setEditor("new")}>
                ＋ 登记游戏
              </button>
            </section>
            <div className="library-intro">
              <div>
                <strong>{collection?.name ?? "我的游戏库"}</strong>
                <span className="count">{total}</span>
                {!collection &&
                  activeFilterSummary.map((tag) => (
                    <span className="pill" key={tag}>
                      {tag}
                    </span>
                  ))}
                {(collection || hasAnyFilter) && (
                  <button onClick={() => browse()}>
                    {collection ? "返回全部作品" : "显示全部作品"}
                  </button>
                )}
              </div>
              <span>
                {librarySortLabels[sort]} · 作品视图
                <button
                  className={"batch-toggle" + (selected ? " active" : "")}
                  onClick={() => setSelected(selected ? null : new Set())}
                >
                  {selected ? "退出批量整理" : "批量整理"}
                </button>
              </span>
            </div>
            <section className="filters">
              <label className="search">
                <span>⌕</span>
                <input
                  aria-label="搜索游戏"
                  placeholder="搜索名称、原名、开发商…"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
              <select
                aria-label="筛选平台"
                value={platform}
                onChange={(e) => {
                  setPlatform(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部平台</option>
                {catalog.platforms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="筛选商店"
                value={store}
                onChange={(e) => {
                  setStore(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部商店</option>
                {catalog.stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="筛选状态"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部状态</option>
                <Options values={statuses} />
              </select>
              <button
                className={favorite ? "favorite-filter selected" : "favorite-filter"}
                aria-pressed={favorite}
                onClick={() => {
                  setFavorite(!favorite);
                  setPage(1);
                }}
              >
                ☆ 收藏
              </button>
            </section>
            <section className="filters advanced-filters" aria-label="拥有记录筛选与排序">
              <select
                aria-label="筛选载体"
                value={mediaType}
                onChange={(e) => {
                  setMediaType(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部载体</option>
                <Options values={mediaTypes} />
              </select>
              <select
                aria-label="筛选获取方式"
                value={acquisitionType}
                onChange={(e) => {
                  setAcquisitionType(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部获取方式</option>
                <Options values={acquisitions} />
              </select>
              <select
                aria-label="筛选访问状态"
                value={accessStatus}
                onChange={(e) => {
                  setAccessStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部访问状态</option>
                <Options values={accessStatuses} />
              </select>
              <select
                aria-label="列表排序"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as typeof sort);
                  setPage(1);
                }}
              >
                {librarySorts.map((v) => (
                  <option key={v} value={v}>
                    {librarySortLabels[v]}
                  </option>
                ))}
              </select>
              <button onClick={() => browse()}>重置筛选</button>
            </section>
            <section className="filters" role="group" aria-label="筛选个人评分">
              <span>个人评分</span>
              {["", ...libraryRatings.filter((v) => v in ratingLabels)].map((value) => (
                <button
                  key={value}
                  className={rating === value ? "favorite-filter selected" : "favorite-filter"}
                  aria-pressed={rating === value}
                  onClick={() => {
                    setRating(value);
                    setPage(1);
                  }}
                >
                  {value === "" ? "全部评分" : ratingLabels[value]}
                </button>
              ))}
            </section>
            <section className="metadata-filters" aria-label="类型与年份筛选">
              <fieldset className="choice-filter" aria-label="筛选游戏类型">
                <legend>游戏类型</legend>
                <div className="filter-choices">
                  <button
                    aria-pressed={!genre && !unclassified}
                    className={!genre && !unclassified ? "selected" : ""}
                    onClick={() => {
                      setGenre("");
                      setUnclassified(false);
                      setPage(1);
                    }}
                  >
                    全部类型
                  </button>
                  <button
                    aria-pressed={unclassified}
                    className={unclassified ? "selected" : ""}
                    onClick={() => {
                      setGenre("");
                      setUnclassified(true);
                      setPage(1);
                    }}
                  >
                    未分类
                  </button>
                  {[...new Set([...filterOptions.genres, ...(genre ? [genre] : [])])].map(
                    (value) => (
                      <button
                        key={value}
                        title={value}
                        aria-label={`类型：${value}`}
                        aria-pressed={genre === value && !unclassified}
                        className={genre === value && !unclassified ? "selected" : ""}
                        onClick={() => {
                          setGenre(value);
                          setUnclassified(false);
                          setPage(1);
                        }}
                      >
                        {value}
                      </button>
                    ),
                  )}
                </div>
              </fieldset>
              <fieldset className="choice-filter" aria-label="筛选拥有版本发售年份">
                <legend>拥有版本发售年份</legend>
                <div className="filter-choices">
                  {[
                    "",
                    "unknown",
                    ...new Set([
                      ...filterOptions.years,
                      ...(year && year !== "unknown" ? [year] : []),
                    ]),
                  ].map((value) => (
                    <button
                      key={value}
                      aria-pressed={year === value}
                      className={year === value ? "selected" : ""}
                      onClick={() => {
                        setYear(value);
                        setPage(1);
                      }}
                    >
                      {value === "" ? "全部年份" : value === "unknown" ? "年份未知" : value}
                    </button>
                  ))}
                </div>
                <p className="muted">
                  按你拥有的发行版本匹配，与平台、商店及载体条件对应同一份记录。
                </p>
              </fieldset>
            </section>
            {loading && (
              <p className="muted" role="status">
                正在读取游戏库…
              </p>
            )}
            {!loading && games.length === 0 ? (
              <section className="empty">
                <div className="empty-mark">▦</div>
                <h2>
                  {collection ||
                  q ||
                  platform ||
                  store ||
                  status ||
                  rating ||
                  genre ||
                  unclassified ||
                  year ||
                  favorite ||
                  mediaType ||
                  acquisitionType ||
                  accessStatus
                    ? "没有符合条件的游戏"
                    : "从你的第一款游戏开始"}
                </h2>
                <p>
                  {collection
                    ? "回到全部作品，在游戏详情的「所属合集」中添加成员。"
                    : "手动登记你拥有的版本，不依赖任何游戏平台接口。"}
                </p>
                {collection ? (
                  <button onClick={() => browse()}>浏览游戏库</button>
                ) : (
                  <button className="primary" onClick={() => setEditor("new")}>
                    ＋ 登记游戏
                  </button>
                )}
              </section>
            ) : (
              <>
                {selected && (
                  <BatchBar
                    selected={selected}
                    pageIds={games.map((g) => g.id)}
                    onSelect={setSelected}
                    onClose={() => setSelected(null)}
                    onDone={async (message) => {
                      await reload(true);
                      setNotice(message);
                    }}
                  />
                )}
                <section className={"game-grid" + (selected ? " selecting" : "")}>
                  {games.map((g) => (
                    <article
                      className={"game-tile" + (selected?.has(g.id) ? " picked" : "")}
                      key={g.id}
                    >
                      <button
                        className="game-card"
                        aria-pressed={selected ? selected.has(g.id) : undefined}
                        onClick={() => {
                          if (!selected)
                            return void run(async () =>
                              setDetail(await api<Game>(`games/${g.id}`)),
                            );
                          const next = new Set(selected);
                          if (!next.delete(g.id)) next.add(g.id);
                          setSelected(next);
                        }}
                      >
                        <div className="cover-wrap">
                          <Cover game={g} />
                          <span className={`status-badge status-${g.profiles[0]?.status}`}>
                            {labels[g.profiles[0]?.status]}
                          </span>
                          {g.profiles[0]?.favorite && <span className="favorite-star">★</span>}
                        </div>
                        <div className="card-text">
                          <h2>{g.localizedTitle || g.title}</h2>
                          <p>
                            {[
                              ...new Set(
                                g.releases
                                  .filter((r) => r.contents.length)
                                  .map((r) => r.platform.name),
                              ),
                            ].join(" · ") || "暂无拥有记录"}
                          </p>
                          <div className="card-bottom">
                            <span>{g.genre || "未分类"}</span>
                            <span className="rating">
                              {formatScore(g.profiles[0]?.rating ?? null)}
                            </span>
                          </div>
                        </div>
                      </button>
                      {g.rawgAttributed && (
                        <small className="muted">
                          来源记录：
                          <SourceLink provider="rawg" />
                        </small>
                      )}
                    </article>
                  ))}
                </section>
              </>
            )}
            <div className="pagination">
              <span>
                共 {total} 款作品 · 第 {page} / {pages} 页
              </span>
              <div>
                <button disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
                  上一页
                </button>
                <button disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>
                  下一页
                </button>
              </div>
            </div>
          </>
        )}
        {view === "overview" && (
          <Overview
            revision={libraryRevision}
            browse={browse}
            onPick={(id) => {
              setPickerCollection(id);
              switchView("picker");
            }}
          />
        )}
        {view === "wishlist" && (
          <WishlistView
            revision={libraryRevision}
            onAdd={() => setEditor("wish")}
            onOpen={(id) => void run(async () => setDetail(await api<Game>("games/" + id)))}
            onChanged={() => reload(true)}
          />
        )}
        {view === "journal" && (
          <PlayJournalView
            revision={libraryRevision}
            onOpen={(id) => void run(async () => setDetail(await api<Game>("games/" + id)))}
            browseStatus={(status) => browse({ status })}
          />
        )}
        {view === "picker" && (
          <PlayPicker
            revision={libraryRevision}
            initialCollection={pickerCollection}
            onStarted={() => reload(true)}
            onOpen={(id) => void run(async () => setDetail(await api<Game>("games/" + id)))}
          />
        )}
        {view === "platforms" && (
          <PlatformManager
            platforms={catalog.platforms}
            canManage={catalog.canManagePlatforms}
            busy={busy}
            onBusyChange={(b) => {
              setBusy(b);
              if (b) {
                setError("");
                setNotice("");
              }
            }}
            onChanged={platformChanged}
          />
        )}
        {view === "backup" && (
          <>
            <section className="page-heading">
              <div>
                <span className="eyebrow">KEEP YOUR COLLECTION</span>
                <h1>
                  收藏值得好好保存<span>.</span>
                </h1>
                <p>备份保存资料与个人记录，不包含密码、会话或服务器密钥。</p>
              </div>
            </section>
            <div className="backup-grid">
              <section className="panel">
                <span className="panel-icon">↗</span>
                <h2>导出完整数据</h2>
                <p>
                  导出格式为 v7，包含截图相册与商店链接、游玩日期、购入价格、自定义合集、Steam
                  关联与忽略规则、字段历史、作品关系、拥有记录及个人资料。支持恢复 v1 至 v7
                  备份。恢复后需重新验证 Steam 账号。本地上传的图片只保存地址，文件在数据目录
                  uploads 文件夹中，请随 appdata 一起备份。
                </p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const data = await api("backup");
                      const url = URL.createObjectURL(
                        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
                      );
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `gameshelf-${new Date().toISOString().slice(0, 10)}.json`;
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                      setNotice("备份已导出，请妥善保存。");
                    })
                  }
                >
                  下载 JSON 备份
                </button>
                <a className="csv-link" href="/api/backup/csv" download>
                  导出 CSV 表格
                </a>
                <p className="muted">
                  CSV 每份拥有记录一行，可用 Excel 或 Numbers 打开，仅用于查看和整理，不能用于恢复。
                </p>
              </section>
              <section className="panel">
                <span className="panel-icon">↙</span>
                <h2>恢复到空库</h2>
                <p>
                  先校验格式与所有关系，再一次性恢复。现有游戏库不会被覆盖；如需恢复，使用新的空实例。
                </p>
                <label className="file-picker">
                  选择 JSON 备份
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void readBackup(f);
                    }}
                  />
                </label>
                {preview && (
                  <div className="restore-preview">
                    <strong>
                      {preview.games} 款作品 · {preview.items} 个拥有记录 · {preview.relations}{" "}
                      条作品关系 · {preview.relationHistory} 条判定历史 · {preview.fieldHistory}{" "}
                      条字段历史 · {preview.steamLinks} 条 Steam 关联 · {preview.steamIgnores}{" "}
                      条忽略规则 · {preview.collections} 个合集
                    </strong>
                    {preview.migratedFrom && (
                      <p>
                        v{preview.migratedFrom} 备份将迁移为 v7，保留原有资料。
                        {preview.migratedFrom === 1 && "作品关系初始为空。"}
                      </p>
                    )}
                    <p>
                      {preview.empty
                        ? "目标库为空，可以恢复。"
                        : "目标库非空，恢复操作将被拒绝；同一已导入备份可幂等重试。"}
                    </p>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => {
                        if (confirm("确认恢复这份备份？"))
                          void run(async () => {
                            const r = await api<{ duplicate: boolean }>(
                              "backup/restore",
                              "POST",
                              backup,
                            );
                            setNotice(
                              r.duplicate
                                ? "该备份已导入，没有重复创建记录。"
                                : "恢复成功，所有关系与个人资料已保留。",
                            );
                            setPreview(null);
                            setBackup(null);
                            setCatalog(await api<Catalog>("catalog"));
                            await reload(true);
                          });
                      }}
                    >
                      确认恢复
                    </button>
                  </div>
                )}
              </section>
              <BlogImport
                onImported={async () => {
                  setCatalog(await api<Catalog>("catalog"));
                  await reload(true);
                }}
              />
            </div>
          </>
        )}
        {view === "steam" && catalog.steamPreview && (
          <SteamLibraryPreview
            configured={catalog.steamPreview.configured}
            disabled={busy}
            onImported={() => reload(true)}
            libraryRevision={libraryRevision}
            onOpen={(id) => void run(async () => setDetail(await api<Game>(`games/${id}`)))}
          />
        )}
        <footer className="page-footer">
          YOUR GAMES. YOUR SERVER. YOUR STORY.<span>GameShelf / 个人收藏工程</span>
        </footer>
      </main>
      {removal && (
        <div className="modal-backdrop item-overlay">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="删除 Steam 关联记录"
          >
            <h2>
              删除{removal.item ? "拥有记录" : "作品"}「
              {removal.game.localizedTitle || removal.game.title}」？
            </h2>
            <p>
              {removal.item
                ? "作品和个人档案将保留。"
                : "该作品的拥有记录、个人资料和合集成员关系将一并删除。"}
              选择「删除并忽略」后，对应账号的 AppID 会进入忽略清单，可在 Steam 预览中解除。
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              <button disabled={busy} onClick={() => setRemoval(null)}>
                取消
              </button>
              <button disabled={busy} onClick={() => void deleteRecord(removal.game, removal.item)}>
                仅删除
              </button>
              <button
                className="danger"
                disabled={busy}
                onClick={() => void deleteRecord(removal.game, removal.item, true)}
              >
                删除并忽略
              </button>
            </div>
          </section>
        </div>
      )}
      {contentEditor && (
        <div className="modal-backdrop item-overlay">
          <section className="modal" role="dialog" aria-modal="true" aria-label="修改发行版本">
            <header>
              <h2>修改发行版本</h2>
              <button aria-label="关闭" disabled={busy} onClick={() => setContentEditor(null)}>
                ×
              </button>
            </header>
            <p className="muted">只修改这一份拥有记录的版本关联，其他拷贝保持原样。</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run(async () => {
                  await api(`contents/${contentEditor.id}`, "PUT", {
                    platformId: f.get("platformId"),
                    releaseDate: f.get("releaseDate"),
                    region: f.get("region"),
                    edition: f.get("edition"),
                  });
                  if (detail) setDetail(await api<Game>(`games/${detail.id}`));
                  setContentEditor(null);
                  await reload(true);
                  setNotice("发行版本已更新，其他拥有记录未改变。");
                });
              }}
            >
              <div className="form-grid">
                <label>
                  发行平台
                  <select name="platformId" required defaultValue={contentEditor.platformId}>
                    {catalog.platforms.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  发行日期
                  <input
                    name="releaseDate"
                    maxLength={10}
                    defaultValue={contentEditor.releaseDate}
                    placeholder="年 / 年-月 / 年-月-日"
                  />
                </label>
                <label>
                  地区
                  <input name="region" maxLength={80} defaultValue={contentEditor.region} />
                </label>
                <label>
                  Edition / 配置
                  <input name="edition" maxLength={120} defaultValue={contentEditor.edition} />
                </label>
              </div>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <div className="modal-actions">
                <button type="button" disabled={busy} onClick={() => setContentEditor(null)}>
                  取消
                </button>
                <button className="primary" disabled={busy}>
                  保存版本
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {itemEditor && (
        <div className="modal-backdrop item-overlay">
          <section className="modal" role="dialog" aria-modal="true" aria-label="修改拥有记录">
            <header>
              <h2>修改拥有记录</h2>
              <button onClick={() => setItemEditor(null)} disabled={busy} aria-label="关闭">
                ×
              </button>
            </header>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run(async () => {
                  await api(`items/${itemEditor.id}`, "PUT", {
                    storeId: String(f.get("storeId") || "") || null,
                    mediaType: f.get("mediaType"),
                    acquisitionType: f.get("acquisitionType"),
                    accessStatus: f.get("accessStatus"),
                    manualTotalOverride:
                      f.get("hours") === "" ? null : Math.round(Number(f.get("hours")) * 3600),
                    manualExtraSeconds: Math.round(Number(f.get("extra")) * 3600),
                    ...priceFrom(f),
                  });
                  if (detail) setDetail(await api<Game>(`games/${detail.id}`));
                  setItemEditor(null);
                  await reload(true);
                });
              }}
            >
              <div className="form-grid">
                <label>
                  商店
                  <select name="storeId" defaultValue={itemEditor.storeId || ""}>
                    <option value="">未指定</option>
                    {catalog.stores.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  载体
                  <select name="mediaType" defaultValue={itemEditor.mediaType}>
                    <Options values={mediaTypes} />
                  </select>
                </label>
                <label>
                  获取方式
                  <select name="acquisitionType" defaultValue={itemEditor.acquisitionType}>
                    <Options values={acquisitions} />
                  </select>
                </label>
                <label>
                  访问状态
                  <select name="accessStatus" defaultValue={itemEditor.accessStatus}>
                    <Options values={accessStatuses} />
                  </select>
                </label>
                <label>
                  替代总时长（小时，留空使用平台值）
                  <input
                    name="hours"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={
                      itemEditor.manualTotalOverride === null
                        ? ""
                        : itemEditor.manualTotalOverride / 3600
                    }
                  />
                </label>
                <label>
                  额外补记（小时）
                  <input
                    name="extra"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={itemEditor.manualExtraSeconds / 3600}
                  />
                </label>
                <PriceFields item={itemEditor} />
              </div>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <div className="modal-actions">
                <button type="button" disabled={busy} onClick={() => setItemEditor(null)}>
                  取消
                </button>
                <button className="primary" disabled={busy}>
                  保存条目
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {editor && (
        <GameEditor
          key={typeof editor === "string" ? editor : editor.id}
          game={typeof editor === "string" ? null : editor}
          wish={editor === "wish"}
          ownership={
            editor === "wish" ? (
              <div className="form-grid">
                <label>
                  优先级
                  <select name="wishPriority" defaultValue="2">
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {wishPriorityLabels[n]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : (
              <OwnershipFields catalog={catalog} />
            )
          }
          translationConfigured={catalog.descriptionTranslation?.configured ?? null}
          error={error}
          busy={busy}
          onClose={() => setEditor(null)}
          onSave={(form, selections, manual) => void save(form, selections, manual)}
        />
      )}
      {detail && !editor && !removal && (
        <div className="modal-backdrop" onClick={() => !busy && setDetail(null)}>
          <section
            className="modal detail-modal"
            role="dialog"
            aria-modal="true"
            aria-label="游戏详情"
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <span className="eyebrow">YOUR COLLECTION</span>
              <button aria-label="关闭" disabled={busy} onClick={() => setDetail(null)}>
                ×
              </button>
            </header>
            <div className="detail-top">
              <Cover game={detail} />
              <div>
                <h1>{detail.localizedTitle || detail.title}</h1>
                <p>{detail.originalTitle || detail.title}</p>
                <span className="pill">{labels[detail.profiles[0]?.status]}</span>
                {detail.profiles[0]?.wishlist && (
                  <span className="pill wish-pill">
                    愿望单 · {wishPriorityLabels[detail.profiles[0].wishPriority] ?? "想要"}
                  </span>
                )}
                <p className="rating">
                  {detail.profiles[0]?.rating == null
                    ? "未评分"
                    : `${formatScore(detail.profiles[0].rating)} / 10 · 好评度 ${(detail.profiles[0].rating * 10).toFixed(1)}%`}
                </p>
                <p>
                  {detail.developer || "开发商未填写"} · {detail.genre || "未分类"}
                </p>
                <HltbLine
                  profile={detail.profiles[0]}
                  played={detail.releases
                    .flatMap((r) => r.contents.map((c) => effectiveSeconds(c.item)))
                    .reduce<number | null>((sum, v) => (v === null ? sum : (sum ?? 0) + v), null)}
                />
              </div>
            </div>
            <p className="preserve">{detail.description || "还没有简介。"}</p>
            <GameShowcase
              key={"showcase-" + detail.id}
              gameId={detail.id}
              profile={detail.profiles[0]}
              onChanged={async () => setDetail(await api<Game>(`games/${detail.id}`))}
            />
            <PlayTimeline
              key={"timeline-" + detail.id}
              gameId={detail.id}
              revision={detail.profiles[0]?.status ?? ""}
              onChanged={() => reload(true)}
            />
            <h3>{detail.profiles[0]?.wishlist ? "还没有拥有版本" : "我拥有的版本"}</h3>
            {detail.releases.flatMap((r) =>
              r.contents.map((c) => (
                <div className="owned-row" key={c.id}>
                  <div>
                    <strong>{r.platform.name}</strong>
                    <p>
                      {c.item.store?.name || "手动登记"} · {labels[c.item.mediaType]} ·{" "}
                      {c.edition?.name || "配置未确认"}
                    </p>
                    <small>
                      {r.releaseDate || "发行日期未知"} · {labels[c.item.acquisitionType]} ·{" "}
                      {labels[c.item.accessStatus]}
                      {c.item.priceMinor !== null &&
                        ` · ${formatPrice(c.item.priceMinor, c.item.currency)}`}
                      {c.item.acquiredAt && ` · ${c.item.acquiredAt} 购入`}
                    </small>
                  </div>
                  <span>
                    {effectiveSeconds(c.item) === null
                      ? "时长未知"
                      : `${(effectiveSeconds(c.item)! / 3600).toFixed(1)} h`}
                  </span>
                  <button
                    disabled={busy}
                    onClick={() =>
                      setContentEditor({
                        id: c.id,
                        platformId: r.platform.id,
                        releaseDate: r.releaseDate,
                        region: r.region,
                        edition: c.edition?.name ?? "",
                      })
                    }
                  >
                    修改版本
                  </button>
                  <button disabled={busy} onClick={() => setItemEditor(c.item)}>
                    修改条目
                  </button>
                  <button disabled={busy} onClick={() => remove(detail, c.item)}>
                    删除条目
                  </button>
                </div>
              )),
            )}
            <details className="add-version" open={detail.profiles[0]?.wishlist || undefined}>
              <summary>
                {detail.profiles[0]?.wishlist
                  ? "＋ 已经买到了？登记拥有版本后移入游戏库"
                  : "＋ 登记另一个拥有版本"}
              </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void run(async () => {
                    await api(`games/${detail.id}/items`, "POST", ownershipFrom(f));
                    setDetail(await api<Game>(`games/${detail.id}`));
                    await reload(true);
                  });
                }}
              >
                <OwnershipFields catalog={catalog} />
                <button className="primary" disabled={busy}>
                  添加拥有版本
                </button>
              </form>
            </details>
            {detail.rawgAttributed && (
              <p className="muted">
                资料来源记录包含 <SourceLink provider="rawg" />。
              </p>
            )}
            <GameCollections
              key={"collections-" + detail.id}
              gameId={detail.id}
              changed={() => reload(true)}
            />
            <FieldHistory
              key={"fields-" + detail.id}
              id={detail.id}
              disabled={busy}
              onBusyChange={setBusy}
              onUpdated={async () => {
                setDetail(await api<Game>(`games/${detail.id}`));
                await reload(true);
              }}
            />
            <GameRelations
              key={"relations-" + detail.id}
              game={detail}
              disabled={busy}
              onBusyChange={setBusy}
              onOpen={(id) => void run(async () => setDetail(await api<Game>(`games/${id}`)))}
            />
            <h3>个人备注</h3>
            <p className="preserve">{detail.profiles[0]?.memo || "还没有备注。"}</p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              <button className="danger" disabled={busy} onClick={() => void remove(detail)}>
                删除作品
              </button>
              <button className="primary" disabled={busy} onClick={() => setEditor(detail)}>
                编辑资料
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function HltbLine({ profile, played }: { profile?: Profile; played: number | null }) {
  if (!profile) return null;
  const times = hltbKeys.filter((k) => profile[k] !== null);
  if (!times.length && !profile.hltbUrl) return null;
  return (
    <p className="hltb-line">
      <span>HLTB</span>
      {times.map((k) => (
        <span key={k}>
          {hltbLabels[k]} {profile[k]!.toFixed(1)} h
        </span>
      ))}
      {played !== null && <span className="hltb-own">我 {(played / 3600).toFixed(1)} h</span>}
      {profile.hltbUrl && (
        <a href={profile.hltbUrl} target="_blank" rel="noreferrer">
          查看 ↗
        </a>
      )}
    </p>
  );
}
