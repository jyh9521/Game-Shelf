"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { localToday, statusLabels } from "@/lib/domain";
import { journalYear, journalYears, type JournalEntry, type PlayJournal } from "@/lib/play-journal";

function Thumb({ entry }: { entry: JournalEntry }) {
  return (
    <span className={`journal-thumb tone-${entry.title.length % 5}`} aria-hidden="true">
      {entry.coverUrl ? (
        <img src={entry.coverUrl} alt="" referrerPolicy="no-referrer" />
      ) : (
        entry.title.slice(0, 2)
      )}
    </span>
  );
}

export function PlayJournalView({
  revision,
  onOpen,
  browseStatus,
}: {
  revision: number;
  onOpen: (gameId: string) => void;
  browseStatus: (status: string) => void;
}) {
  const [data, setData] = useState<PlayJournal>();
  const [error, setError] = useState("");
  const thisYear = localToday().slice(0, 4);
  const [year, setYear] = useState(thisYear);
  useEffect(() => {
    let current = true;
    api<PlayJournal>("journal")
      .then((d) => current && (setData(d), setError("")))
      .catch((e) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [revision]);
  const playing = data?.entries.filter((e) => e.status === "PLAYING") ?? [];
  const summary = data ? journalYear(data.entries, year) : null;
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>游玩历程</h1>
          <p>按年份回看开始和通关的作品。改为游玩中、已通关或已完成时会自动记下日期。</p>
        </div>
        {data && (
          <label className="journal-year">
            年份
            <select value={year} onChange={(e) => setYear(e.target.value)}>
              {journalYears(data.entries, thisYear).map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </label>
        )}
      </section>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!data || !summary ? (
        !error && <p role="status">正在读取游玩记录…</p>
      ) : (
        <>
          <div className="overview-counts">
            {(
              [
                [`${year} 年开始`, summary.started],
                [`${year} 年通关 / 完成`, summary.finished],
                ["正在游玩", playing.length],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          {!!data.undated && (
            <p className="entitlements">
              另有 {data.undated} 款已通关或已完成的作品没有记录日期，
              <button className="link-button" onClick={() => browseStatus("CLEARED")}>
                去游戏库补记
              </button>
              。
            </p>
          )}
          {!!playing.length && (
            <section className="panel journal-playing">
              <h2>正在游玩</h2>
              <div className="journal-row">
                {playing.map((entry) => (
                  <button key={entry.gameId} onClick={() => onOpen(entry.gameId)}>
                    <Thumb entry={entry} />
                    <span>
                      <strong>{entry.title}</strong>
                      <small>
                        {entry.startedAt ? `开始于 ${entry.startedAt}` : "开始日期未记录"}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="panel journal-timeline">
            <h2>{year} 年时间线</h2>
            {!summary.months.length && (
              <p>这一年还没有记录。把作品改为游玩中或已通关后，会出现在这里。</p>
            )}
            {summary.months.map(({ month, events }) => (
              <div className="journal-month" key={month}>
                <h3>{month ? `${Number(month)} 月` : "月份未记录"}</h3>
                <ol>
                  {events.map(({ date, kind, entry }) => (
                    <li key={kind + entry.gameId}>
                      <button onClick={() => onOpen(entry.gameId)}>
                        <time>{date.slice(5) || year}</time>
                        <span className={"journal-kind " + kind}>
                          {kind === "started" ? "开始" : "通关"}
                        </span>
                        <Thumb entry={entry} />
                        <span>
                          <strong>{entry.title}</strong>
                          <small>
                            {statusLabels[entry.status as keyof typeof statusLabels]}
                            {entry.rating ? " · " + "★".repeat(entry.rating) : ""}
                          </small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </section>
        </>
      )}
    </>
  );
}
