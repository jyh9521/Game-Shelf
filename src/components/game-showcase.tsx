"use client";
import { useEffect, useState } from "react";
import { api, uploadImage } from "@/lib/client-api";
import {
  availabilityLabels,
  availabilityValues,
  type Screenshot,
  type StoreLink,
} from "@/lib/domain";

type Profile = { screenshots?: Screenshot[]; storeLinks?: StoreLink[]; availability?: string };
type Draft = { screenshots: Screenshot[]; storeLinks: StoreLink[]; availability: string };

const move = <T,>(list: T[], i: number, to: number) => {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[i], next[to]] = [next[to], next[i]];
  return next;
};

/** Screenshot gallery, official store links and availability of one work. */
export function GameShowcase({
  gameId,
  profile,
  onChanged,
}: {
  gameId: string;
  profile: Profile | undefined;
  onChanged: () => Promise<void>;
}) {
  const saved: Draft = {
    screenshots: profile?.screenshots ?? [],
    storeLinks: profile?.storeLinks ?? [],
    availability: profile?.availability ?? "",
  };
  const [draft, setDraft] = useState<Draft | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [newUrl, setNewUrl] = useState("");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shots = saved.screenshots;

  useEffect(() => {
    if (viewing === null) return;
    // Capture phase, so Escape closes only the lightbox and not the detail dialog too.
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        setViewing(null);
      }
      if (e.key === "ArrowLeft") setViewing((v) => (v! + shots.length - 1) % shots.length);
      if (e.key === "ArrowRight") setViewing((v) => (v! + 1) % shots.length);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [viewing, shots.length]);

  async function work(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const upload = (files: FileList | null) =>
    work(async () => {
      const urls: string[] = [];
      for (const file of Array.from(files ?? [])) urls.push(await uploadImage(file));
      setDraft(
        (d) =>
          d && {
            ...d,
            screenshots: [...d.screenshots, ...urls.map((url) => ({ url, caption: "" }))],
          },
      );
    });
  const save = (d: Draft) =>
    work(async () => {
      await api(`games/${gameId}/showcase`, "PUT", d);
      setDraft(null);
      await onChanged();
    });

  if (!draft)
    return (
      <section className="showcase">
        <div className="play-timeline-head">
          <h3>截图与购买渠道</h3>
          <button disabled={busy} onClick={() => setDraft(saved)}>
            编辑
          </button>
        </div>
        <p className="showcase-stores">
          <span className={"availability " + (saved.availability || "unknown")}>
            正版获取：{availabilityLabels[saved.availability] ?? "状态未知"}
          </span>
          {saved.storeLinks.map((s, i) => (
            <a key={i} href={s.url} target="_blank" rel="noreferrer" title={s.note || undefined}>
              {s.name}
              {s.region && ` · ${s.region}`} ↗
            </a>
          ))}
        </p>
        {shots.length ? (
          <div className="gallery">
            {(all ? shots : shots.slice(0, 12)).map((s, i) => (
              <button key={i} type="button" onClick={() => setViewing(i)} title={s.caption}>
                <img
                  src={s.url}
                  alt={s.caption || `截图 ${i + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">还没有截图。可以上传本地图片或填写图片链接。</p>
        )}
        {shots.length > 12 && (
          <button type="button" className="gallery-more" onClick={() => setAll(!all)}>
            {all ? "收起" : `显示全部 ${shots.length} 张截图`}
          </button>
        )}
        {viewing !== null && shots[viewing] && (
          <div
            className="lightbox"
            role="dialog"
            aria-label="截图"
            onClick={() => setViewing(null)}
          >
            <img
              src={shots[viewing].url}
              alt={shots[viewing].caption}
              referrerPolicy="no-referrer"
            />
            <p onClick={(e) => e.stopPropagation()}>
              <button onClick={() => setViewing((viewing + shots.length - 1) % shots.length)}>
                ‹
              </button>
              <span>
                {viewing + 1} / {shots.length}
                {shots[viewing].caption && ` · ${shots[viewing].caption}`}
              </span>
              <button onClick={() => setViewing((viewing + 1) % shots.length)}>›</button>
              <button onClick={() => setViewing(null)}>关闭</button>
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </section>
    );

  const setShot = (i: number, s: Screenshot) =>
    setDraft({ ...draft, screenshots: draft.screenshots.map((x, k) => (k === i ? s : x)) });
  const setStore = (i: number, s: StoreLink) =>
    setDraft({ ...draft, storeLinks: draft.storeLinks.map((x, k) => (k === i ? s : x)) });
  return (
    <section className="showcase">
      <div className="play-timeline-head">
        <h3>截图与购买渠道</h3>
      </div>
      <form
        className="showcase-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save(draft);
        }}
      >
        <label>
          正版获取状态
          <select
            value={draft.availability}
            onChange={(e) => setDraft({ ...draft, availability: e.target.value })}
          >
            {["", ...availabilityValues].map((v) => (
              <option key={v} value={v}>
                {availabilityLabels[v]}
              </option>
            ))}
          </select>
        </label>
        <h4>官方商店链接</h4>
        {draft.storeLinks.map((s, i) => (
          <div className="showcase-row" key={i}>
            <input
              required
              maxLength={100}
              placeholder="商店，如 Steam"
              value={s.name}
              onChange={(e) => setStore(i, { ...s, name: e.target.value })}
            />
            <input
              maxLength={20}
              placeholder="地区"
              value={s.region}
              onChange={(e) => setStore(i, { ...s, region: e.target.value })}
            />
            <input
              required
              type="url"
              maxLength={2000}
              placeholder="https://"
              value={s.url}
              onChange={(e) => setStore(i, { ...s, url: e.target.value })}
            />
            <input
              maxLength={500}
              placeholder="备注"
              value={s.note}
              onChange={(e) => setStore(i, { ...s, note: e.target.value })}
            />
            <button
              type="button"
              onClick={() =>
                setDraft({ ...draft, storeLinks: draft.storeLinks.filter((_, k) => k !== i) })
              }
            >
              删除
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setDraft({
              ...draft,
              storeLinks: [...draft.storeLinks, { name: "", region: "", url: "", note: "" }],
            })
          }
        >
          ＋ 商店链接
        </button>
        <h4>截图相册（{draft.screenshots.length}）</h4>
        <div className="showcase-shots">
          {draft.screenshots.map((s, i) => (
            <div className="showcase-shot" key={s.url + i}>
              <img src={s.url} alt="" loading="lazy" referrerPolicy="no-referrer" />
              <input
                maxLength={200}
                placeholder="说明（可选）"
                value={s.caption}
                onChange={(e) => setShot(i, { ...s, caption: e.target.value })}
              />
              <span>
                <button
                  type="button"
                  title="前移"
                  onClick={() =>
                    setDraft({ ...draft, screenshots: move(draft.screenshots, i, i - 1) })
                  }
                >
                  ‹
                </button>
                <button
                  type="button"
                  title="后移"
                  onClick={() =>
                    setDraft({ ...draft, screenshots: move(draft.screenshots, i, i + 1) })
                  }
                >
                  ›
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDraft({ ...draft, screenshots: draft.screenshots.filter((_, k) => k !== i) })
                  }
                >
                  删除
                </button>
              </span>
            </div>
          ))}
        </div>
        <div className="showcase-add">
          <label className="file-button">
            上传本地图片
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              disabled={busy}
              onChange={(e) => {
                void upload(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          <input
            type="url"
            maxLength={2000}
            placeholder="或粘贴图片链接 https://…"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
          />
          <button
            type="button"
            disabled={!/^https?:\/\/\S+$/.test(newUrl.trim())}
            onClick={() => {
              setDraft({
                ...draft,
                screenshots: [...draft.screenshots, { url: newUrl.trim(), caption: "" }],
              });
              setNewUrl("");
            }}
          >
            添加链接
          </button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={() => setDraft(null)}>
            取消
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "处理中…" : "保存"}
          </button>
        </div>
      </form>
    </section>
  );
}
