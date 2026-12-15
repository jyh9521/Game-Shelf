import { db } from "./db";
import type { PlayEventKind } from "./domain";

export type JournalGame = {
  gameId: string;
  title: string;
  coverUrl: string;
  status: string;
  rating: number | null;
};
export type JournalEvent = {
  id: string;
  date: string;
  kind: PlayEventKind;
  note: string;
  game: JournalGame;
};
const finishKinds = ["FINISH", "COMPLETE"];

/** Every dated play event of the user, plus the works currently being played. */
export async function playJournal(userId: string) {
  const profiles = await db.userGameProfile.findMany({
    where: { userId, OR: [{ playEvents: { some: {} } }, { status: "PLAYING" }] },
    select: {
      gameId: true,
      status: true,
      rating: true,
      metadata: { select: { title: true, localizedTitle: true, coverUrl: true } },
      game: { select: { title: true, localizedTitle: true, coverUrl: true } },
      playEvents: { select: { id: true, date: true, kind: true, note: true } },
    },
  });
  const undated = await db.userGameProfile.count({
    where: {
      userId,
      status: { in: ["CLEARED", "COMPLETED"] },
      playEvents: { none: { kind: { in: finishKinds }, date: { not: "" } } },
    },
  });
  const events: JournalEvent[] = [];
  const playing: (JournalGame & { since: string })[] = [];
  for (const { metadata, game: base, playEvents, ...p } of profiles) {
    const m = metadata ?? base;
    const game = {
      ...p,
      rating: p.rating === null ? null : p.rating / 100,
      title: m.localizedTitle || m.title,
      coverUrl: m.coverUrl,
    };
    for (const e of playEvents)
      if (e.date) events.push({ ...e, kind: e.kind as PlayEventKind, game });
    if (p.status === "PLAYING")
      playing.push({
        ...game,
        since: playEvents
          .filter((e) => e.kind === "START" && e.date)
          .reduce((latest, e) => (e.date > latest ? e.date : latest), ""),
      });
  }
  return { events, playing, undated };
}
export type PlayJournal = Awaited<ReturnType<typeof playJournal>>;

/** Events of one year, newest first, grouped by month ("" when only the year is known). */
export function journalYear(events: JournalEvent[], year: string) {
  const list = events
    .filter((e) => e.date.slice(0, 4) === year)
    .sort((a, b) => b.date.localeCompare(a.date) || a.game.title.localeCompare(b.game.title));
  const months = new Map<string, JournalEvent[]>();
  for (const event of list) {
    const month = event.date.slice(5, 7);
    months.set(month, [...(months.get(month) ?? []), event]);
  }
  const games = (kinds: string[]) =>
    new Set(list.filter((e) => kinds.includes(e.kind)).map((e) => e.game.gameId)).size;
  return {
    started: games(["START"]),
    finished: games(finishKinds),
    months: [...months].map(([month, events]) => ({ month, events })),
  };
}
export function journalYears(events: JournalEvent[], current: string) {
  return [...new Set([current, ...events.map((e) => e.date.slice(0, 4))])].sort().reverse();
}
