import { db } from "@/lib/db";
import { beforeSteamDeletion } from "@/lib/steam-activity";
import { ownershipInput } from "@/lib/domain";
import { addOwnership, ownsGame } from "@/lib/library";
import { buildLibraryQuery, buildLibraryFilterOptions } from "@/lib/library-query";
import { relationInput } from "@/lib/relation-domain";
import { addEvent, listEvents } from "@/lib/play-events";
import { listRelations, createRelation } from "@/lib/relations";
import {
  createGame,
  effectiveGame,
  reportFields,
  unlockField,
  updateGame,
} from "@/lib/game-metadata";
import { createGameInput, unlockInput, updateGameInput } from "@/lib/metadata-domain";
import { body, HttpError, result, type UserContext } from "./http";

const PAGE_SIZE = 24;

async function listGames({ req, user }: UserContext) {
  const { where, orderBy, page } = buildLibraryQuery(req.nextUrl.searchParams, user.id);
  const total = await db.userGameProfile.count({ where });
  const profiles = await db.userGameProfile.findMany({
    where,
    orderBy,
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    include: {
      metadata: true,
      game: {
        include: {
          releases: {
            include: {
              platform: true,
              contents: {
                where: { item: { userId: user.id } },
                include: { item: { include: { store: true } }, edition: true },
              },
            },
          },
        },
      },
    },
  });
  const items = profiles.map((p) => effectiveGame(p.game, p));
  // 候选来自当前用户的完整库，而不是当前页或当前筛选结果。
  const genres = await db.userGameMetadata.groupBy({
    by: ["genre"],
    where: { profile: { userId: user.id } },
  });
  const dates = await db.release.groupBy({
    by: ["releaseDate"],
    where: {
      game: { profiles: { some: { userId: user.id } } },
      contents: { some: { item: { userId: user.id } } },
    },
  });
  return result({
    items,
    total,
    page: Math.floor(page),
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    filters: buildLibraryFilterOptions(genres, dates),
  });
}

async function getGame(userId: string, id: string) {
  const p = await db.userGameProfile.findUnique({
    where: { userId_gameId: { userId, gameId: id } },
    include: {
      metadata: true,
      game: {
        include: {
          releases: {
            include: {
              platform: true,
              editions: true,
              contents: {
                where: { item: { userId } },
                include: {
                  item: {
                    include: {
                      store: true,
                      steamLinks: { where: { userId }, select: { id: true } },
                    },
                  },
                  edition: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!p) throw new HttpError(404, "游戏不存在");
  return result(effectiveGame(p.game, p));
}

async function deleteGame(userId: string, id: string, ignoreSteam: boolean) {
  await db.$transaction(async (tx) => {
    await beforeSteamDeletion(tx, userId, { gameId: id }, ignoreSteam);
    const contents = await tx.libraryItemContent.findMany({
      where: { release: { gameId: id }, item: { userId } },
    });
    await tx.libraryItemContent.deleteMany({
      where: { id: { in: contents.map((c) => c.id) } },
    });
    await tx.libraryItem.deleteMany({ where: { userId, contents: { none: {} } } });
    const relationshipWhere = {
      userId,
      OR: [{ sourceGameId: id }, { targetGameId: id }],
    };
    await tx.gameRelation.deleteMany({ where: relationshipWhere });
    await tx.gameRelationEvent.deleteMany({ where: relationshipWhere });
    await tx.userGameProfile.delete({
      where: { userId_gameId: { userId, gameId: id } },
    });
    if (!(await tx.userGameProfile.count({ where: { gameId: id } })))
      await tx.game.delete({ where: { id } });
  });
  return result({ ok: true });
}

export async function handleGames(ctx: UserContext) {
  const { req, path, key, method, user } = ctx;
  if (key === "games" && method === "GET") return listGames(ctx);
  if (key === "games" && method === "POST")
    return result(await createGame(user.id, createGameInput.parse(await body(req))), 201);
  if (path[0] !== "games" || !path[1]) return null;

  const id = path[1];
  if (!(await ownsGame(user.id, id))) throw new HttpError(404, "游戏不存在");
  if (path.length === 2 && method === "GET") return getGame(user.id, id);
  if (path.length === 2 && method === "PUT")
    return result(await updateGame(user.id, id, updateGameInput.parse(await body(req))));
  if (path.length === 3 && path[2] === "fields" && method === "GET")
    return result(await reportFields(user.id, id));
  if (path.length === 4 && path[2] === "fields" && path[3] === "unlock" && method === "POST")
    return result(await unlockField(user.id, id, unlockInput.parse(await body(req))));
  if (path.length === 2 && method === "DELETE")
    return deleteGame(user.id, id, req.nextUrl.searchParams.get("ignoreSteam") === "true");
  if (path.length === 3 && path[2] === "items" && method === "POST") {
    const input = ownershipInput.parse(await body(req));
    return result(await db.$transaction((tx) => addOwnership(tx, user.id, id, input)), 201);
  }
  if (path.length === 3 && path[2] === "events") {
    if (method === "GET") return result(await listEvents(user.id, id));
    if (method === "POST") return result(await addEvent(user.id, id, await body(req)), 201);
  }
  if (path.length === 3 && path[2] === "relations") {
    if (method === "GET") return result(await listRelations(user.id, id));
    if (method === "POST")
      return result(await createRelation(user.id, id, relationInput.parse(await body(req))), 201);
  }
  return null;
}
