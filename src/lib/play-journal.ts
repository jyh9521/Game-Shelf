import { db } from "./db";

export type JournalEntry = {
  gameId: string;
  title: string;
  coverUrl: string;
  status: string;
  rating: number | null;
  startedAt: string;
  finishedAt: string;
};

/** Games with a recorded start / finish date, plus everything currently being played. */
export async function playJournal(userId: string) {
  const rows = await db.userGameProfile.findMany({
    where: {
      userId,
      OR: [{ startedAt: { not: "" } }, { finishedAt: { not: "" } }, { status: "PLAYING" }],
    },
    select: {
      gameId: true,
      status: true,
      rating: true,
      startedAt: true,
      finishedAt: true,
      metadata: { select: { title: true, localizedTitle: true, coverUrl: true } },
      game: { select: { title: true, localizedTitle: true, coverUrl: true } },
    },
  });
  const undated = await db.userGameProfile.count({
    where: { userId, status: { in: ["CLEARED", "COMPLETED"] }, finishedAt: "" },
  });
  const entries: JournalEntry[] = rows.map(({ metadata, game, ...p }) => {
    const m = metadata ?? game;
    return { ...p, title: m.localizedTitle || m.title, coverUrl: m.coverUrl };
  });
  return { entries, undated };
}
export type PlayJournal = Awaited<ReturnType<typeof playJournal>>;

export type JournalEvent = { date: string; kind: "started" | "finished"; entry: JournalEntry };
/** Flatten dated entries into events for one year, newest first. */
export function journalYear(entries: JournalEntry[], year: string) {
  const events: JournalEvent[] = [];
  for (const entry of entries) {
    if (entry.startedAt.startsWith(year))
      events.push({ date: entry.startedAt, kind: "started", entry });
    if (entry.finishedAt.startsWith(year))
      events.push({ date: entry.finishedAt, kind: "finished", entry });
  }
  events.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      Number(a.kind === "started") - Number(b.kind === "started") ||
      a.entry.title.localeCompare(b.entry.title),
  );
  const months = new Map<string, JournalEvent[]>();
  for (const event of events) {
    const month = event.date.slice(5, 7) || "";
    months.set(month, [...(months.get(month) ?? []), event]);
  }
  return {
    started: events.filter((e) => e.kind === "started").length,
    finished: events.filter((e) => e.kind === "finished").length,
    months: [...months].map(([month, list]) => ({ month, events: list })),
  };
}
export function journalYears(entries: JournalEntry[], current: string) {
  const years = new Set([current]);
  for (const e of entries)
    for (const date of [e.startedAt, e.finishedAt]) if (date) years.add(date.slice(0, 4));
  return [...years].sort().reverse();
}
