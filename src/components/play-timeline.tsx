"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { localToday, playEventKinds, playEventLabels, type PlayEventKind } from "@/lib/domain";

type PlayEvent = { id: string; date: string; kind: PlayEventKind; note: string };
type Draft = { id: string | null; kind: PlayEventKind; date: string; note: string };

/** Per-work timeline: start, clear, pause and free notes, several times over if replayed. */
export function PlayTimeline({
  gameId,
  revision,
  onChanged,
}: {
  gameId: string;
  revision: string;
  onChanged: () => Promise<void>;
}) {
  const [events, setEvents] = useState<PlayEvent[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    api<PlayEvent[]>(`games/${gameId}/events`)
      .then((list) => current && setEvents(list))
      .catch((e) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [gameId, revision, refresh]);
  async function change(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      setDraft(null);
      setRefresh((n) => n + 1);
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const save = (d: Draft) =>
    change(() =>
      api(d.id ? `events/${d.id}` : `games/${gameId}/events`, d.id ? "PUT" : "POST", {
        kind: d.kind,
        date: d.date.trim(),
        note: d.note,
      }),
    );
  return (
    <section className="play-timeline">
      <div className="play-timeline-head">
        <h3>游玩时间线</h3>
        {!draft && (
          <button
            disabled={busy}
            onClick={() => setDraft({ id: null, kind: "NOTE", date: localToday(), note: "" })}
          >
            ＋ 记一笔
          </button>
        )}
      </div>
      {draft && (
        <form
          className="play-event-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save(draft);
          }}
        >
          <label>
            事件
            <select
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value as PlayEventKind })}
            >
              {playEventKinds.map((k) => (
                <option key={k} value={k}>
                  {playEventLabels[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            日期
            <input
              value={draft.date}
              maxLength={10}
              placeholder="2025 / 2025-06 / 2025-06-14"
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            />
          </label>
          <label className="wide">
            心得 / 说明
            <textarea
              rows={3}
              maxLength={20000}
              value={draft.note}
              placeholder="例如：通关 Switch 2 版，掌机模式分辨率不高。"
              onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            />
          </label>
          <div className="modal-actions">
            <button type="button" disabled={busy} onClick={() => setDraft(null)}>
              取消
            </button>
            <button className="primary" disabled={busy}>
              保存
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!events.length && !draft ? (
        <p className="muted">还没有记录。改变游玩状态时会自动记下日期，也可以手动补写。</p>
      ) : (
        <ol className="play-events">
          {events.map((e) => (
            <li key={e.id}>
              <time>{e.date || "日期未记录"}</time>
              <span className={"journal-kind " + e.kind}>{playEventLabels[e.kind]}</span>
              <div>
                {e.note && <p className="preserve">{e.note}</p>}
                <span className="play-event-actions">
                  <button disabled={busy} onClick={() => setDraft({ ...e })}>
                    编辑
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void change(() => api(`events/${e.id}`, "DELETE"))}
                  >
                    删除
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
