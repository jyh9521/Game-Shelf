import { z } from "zod";
import { db } from "./db";
import {
  gameInput,
  ownershipInput,
  date,
  statuses,
  playEventInput,
  score,
  fromStoredScore,
  toStoredScore,
  parseList,
  screenshotInput,
  showcaseInput,
  storeLinkInput,
  type Screenshot,
  type StoreLink,
} from "./domain";
import { hashToken } from "./auth";
import {
  relationRecord,
  relationEventRecord,
  validateRelationGraph,
  validateRelationHistory,
} from "./relation-domain";
import {
  encodeLocks,
  fieldEventRecord,
  fieldValue,
  lockedFields,
  metadataFields,
  metadataOf,
  searchTextOf,
  validateFieldHistory,
  type MetadataField,
} from "./metadata-domain";
import { fieldEventData, serializeFieldEvent } from "./game-metadata";
import { steamIgnoreRecord, steamLinkRecord } from "./steam-import-domain";
import { collectionName } from "./collections";
const id = z.string().min(1).max(100);
const timestamp = z.iso.datetime();
const nullableSeconds = z.number().int().min(0).max(2147483647).nullable();
const backupV1 = z
  .object({
    format: z.literal("gameshelf"),
    schema_version: z.literal(1),
    exportedAt: timestamp,
    platforms: z.array(z.object({ id, name: z.string().min(1).max(120) }).strict()).max(1000),
    stores: z.array(z.object({ id, name: z.string().min(1).max(120) }).strict()).max(1000),
    games: z
      .array(
        gameInput
          .pick({
            title: true,
            originalTitle: true,
            localizedTitle: true,
            description: true,
            developer: true,
            publisher: true,
            genre: true,
            coverUrl: true,
          })
          .extend({ id, createdAt: timestamp, updatedAt: timestamp })
          .strict(),
      )
      .max(100000),
    releases: z
      .array(
        z
          .object({ id, gameId: id, platformId: id, region: z.string().max(80), releaseDate: date })
          .strict(),
      )
      .max(300000),
    editions: z
      .array(z.object({ id, releaseId: id, name: z.string().min(1).max(120) }).strict())
      .max(300000),
    items: z
      .array(
        ownershipInput
          .omit({
            platformId: true,
            releaseDate: true,
            region: true,
            edition: true,
            priceMinor: true,
            currency: true,
            acquiredAt: true,
          })
          .extend({ id, sourceTotalSeconds: nullableSeconds, createdAt: timestamp })
          .strict(),
      )
      .max(300000),
    contents: z
      .array(z.object({ id, libraryItemId: id, releaseId: id, editionId: id.nullable() }).strict())
      .max(300000),
    profiles: z
      .array(
        z
          .object({
            id,
            gameId: id,
            status: z.enum(statuses),
            rating: z.number().int().min(1).max(5).nullable(),
            favorite: z.boolean(),
            memo: z.string().max(20000),
            overridesJson: z
              .string()
              .max(100000)
              .refine((s) => {
                try {
                  const o = JSON.parse(s);
                  return (
                    o &&
                    !Array.isArray(o) &&
                    typeof o === "object" &&
                    Object.values(o).every(
                      (v) =>
                        v &&
                        typeof v === "object" &&
                        (v as { mode?: string }).mode === "MANUAL_OVERRIDE",
                    )
                  );
                } catch {
                  return false;
                }
              }),
          })
          .strict(),
      )
      .max(100000),
  })
  .strict();
const backupV2 = backupV1
  .extend({
    schema_version: z.literal(2),
    relations: z.array(relationRecord).max(300000),
    relationHistory: z.array(relationEventRecord).max(300000),
  })
  .strict();
const v3Profile = backupV1.shape.profiles.element.extend({
  overridesJson: backupV1.shape.profiles.element.shape.overridesJson.refine((s) => {
    try {
      return Object.entries(JSON.parse(s)).every(([key, value]) => {
        const override = value as { mode: string; value: unknown };
        return (
          metadataFields.includes(key as MetadataField) &&
          Object.keys(override).length === 2 &&
          fieldValue(key as MetadataField, override.value)
        );
      });
    } catch {
      return false;
    }
  }),
});
const backupV3 = backupV2
  .extend({
    schema_version: z.literal(3),
    fieldHistory: z.array(fieldEventRecord).max(300000),
    profiles: z.array(v3Profile).max(100000),
  })
  .strict();
const backupV4 = backupV3
  .extend({ schema_version: z.literal(4), steamLinks: z.array(steamLinkRecord).max(300000) })
  .strict();
const collectionRecord = z
  .object({ id, name: collectionName, gameIds: z.array(id).max(100000) })
  .strict();
const backupV5 = backupV4
  .extend({
    schema_version: z.literal(5),
    steamIgnores: z.array(steamIgnoreRecord).max(300000),
    collections: z.array(collectionRecord).max(100000),
  })
  .strict();
const playEventRecord = playEventInput
  .extend({ id, gameId: id, note: z.string().max(20000), createdAt: timestamp })
  .strict();
const minutes = z.number().int().min(0).max(6000000).nullable().default(null);
const backupV6 = backupV5
  .extend({
    schema_version: z.literal(6),
    profiles: z
      .array(
        v3Profile
          .extend({
            rating: score.nullable(),
            wishlist: z.boolean(),
            wishPriority: z.number().int().min(0).max(3),
            hltbUrl: z.string().max(2000).default(""),
            hltbMain: minutes,
            hltbExtras: minutes,
            hltbComplete: minutes,
          })
          .strict(),
      )
      .max(100000),
    playEvents: z.array(playEventRecord).max(300000),
    items: z
      .array(
        backupV1.shape.items.element
          .extend({
            priceMinor: ownershipInput.shape.priceMinor.unwrap(),
            currency: ownershipInput.shape.currency.unwrap(),
            acquiredAt: date,
          })
          .strict(),
      )
      .max(300000),
  })
  .strict();
const backupV7 = backupV6
  .extend({
    schema_version: z.literal(7),
    profiles: z
      .array(
        backupV6.shape.profiles.element
          .extend({
            screenshots: z.array(screenshotInput).max(300),
            storeLinks: z.array(storeLinkInput).max(50),
            availability: showcaseInput.shape.availability,
          })
          .strict(),
      )
      .max(100000),
  })
  .strict();
function validateLocks(
  b: Pick<z.infer<typeof backupV3>, "games" | "profiles">,
  ctx: z.RefinementCtx,
) {
  const games = new Map(b.games.map((game) => [game.id, game]));
  for (const [index, profile] of b.profiles.entries()) {
    const game = games.get(profile.gameId);
    if (!game) continue; // validated together with the other references
    const locks = lockedFields(profile.overridesJson);
    if (
      locks.size &&
      [...locks].some((field) => JSON.parse(profile.overridesJson)[field].value !== game[field])
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["profiles", index, "overridesJson"],
        message: "锁定值与作品资料不一致",
      });
    }
  }
}
// Old versions gain empty link data; no backup can restore account authentication.
export const backupSchema = z
  .discriminatedUnion("schema_version", [
    backupV1,
    backupV2,
    backupV3,
    backupV4,
    backupV5,
    backupV6,
    backupV7,
  ])
  .superRefine((b, ctx) => {
    if ("fieldHistory" in b) validateLocks(b, ctx);
  })
  .transform((b) => ({
    ...b,
    schema_version: 7 as const,
    // Before v6 ratings were 1-5 stars; they become the 0-10 score (4 stars -> 8).
    profiles: b.profiles.map((p) => ({
      wishlist: false,
      wishPriority: 0,
      hltbUrl: "",
      hltbMain: null as number | null,
      hltbExtras: null as number | null,
      hltbComplete: null as number | null,
      screenshots: [] as Screenshot[],
      storeLinks: [] as StoreLink[],
      availability: "" as z.infer<typeof showcaseInput.shape.availability>,
      ...p,
      rating: b.schema_version < 6 && p.rating !== null ? p.rating * 2 : p.rating,
    })),
    items: b.items.map((i) => ({
      priceMinor: null as number | null,
      currency: "",
      acquiredAt: "",
      ...i,
    })),
    relations: "relations" in b ? b.relations : [],
    relationHistory: "relationHistory" in b ? b.relationHistory : [],
    fieldHistory: "fieldHistory" in b ? b.fieldHistory : [],
    steamLinks: "steamLinks" in b ? b.steamLinks : [],
    steamIgnores: "steamIgnores" in b ? b.steamIgnores : [],
    collections: "collections" in b ? b.collections : [],
    playEvents: "playEvents" in b ? b.playEvents : [],
  }));
export type Backup = z.infer<typeof backupSchema>;
export function validateReferences(b: Backup) {
  const sets = new Map<string, Set<string>>();
  for (const name of [
    "platforms",
    "stores",
    "games",
    "releases",
    "editions",
    "items",
    "contents",
    "profiles",
    "relations",
    "relationHistory",
    "fieldHistory",
    "steamLinks",
    "steamIgnores",
    "collections",
    "playEvents",
  ] as const) {
    const ids = b[name].map((v) => v.id);
    if (new Set(ids).size !== ids.length) throw new Error(`${name} 存在重复 ID`);
    sets.set(name, new Set(ids));
  }
  const ref = (name: string, key: string) => {
    if (!sets.get(name)?.has(key)) throw new Error(`悬空引用：${name}`);
  };
  for (const list of [b.platforms, b.stores, b.collections])
    if (new Set(list.map((v) => v.name)).size !== list.length) throw new Error("名称重复");
  const releaseKeys = new Set<string>();
  for (const r of b.releases) {
    ref("games", r.gameId);
    ref("platforms", r.platformId);
    const k = JSON.stringify([r.gameId, r.platformId, r.region, r.releaseDate]);
    if (releaseKeys.has(k)) throw new Error("发行身份重复");
    releaseKeys.add(k);
  }
  const editionKeys = new Set<string>();
  for (const e of b.editions) {
    ref("releases", e.releaseId);
    const k = JSON.stringify([e.releaseId, e.name]);
    if (editionKeys.has(k)) throw new Error("Edition 身份重复");
    editionKeys.add(k);
  }
  for (const i of b.items) if (i.storeId) ref("stores", i.storeId);
  const editionMap = new Map(b.editions.map((e) => [e.id, e.releaseId]));
  const releaseMap = new Map(b.releases.map((r) => [r.id, r.gameId]));
  const keys = new Set<string>();
  const ownedGames = new Set<string>();
  for (const c of b.contents) {
    ref("items", c.libraryItemId);
    ref("releases", c.releaseId);
    if (c.editionId) {
      ref("editions", c.editionId);
      if (editionMap.get(c.editionId) !== c.releaseId) throw new Error("Edition 不属于发行版本");
    }
    const k = JSON.stringify([c.libraryItemId, c.releaseId]);
    if (keys.has(k)) throw new Error("内容关系重复");
    keys.add(k);
    ownedGames.add(JSON.stringify([c.libraryItemId, releaseMap.get(c.releaseId)]));
  }
  const profiles = new Set<string>();
  for (const p of b.profiles) {
    ref("games", p.gameId);
    if (profiles.has(p.gameId)) throw new Error("作品档案重复");
    profiles.add(p.gameId);
  }
  for (const c of b.collections) {
    if (new Set(c.gameIds).size !== c.gameIds.length) throw new Error("合集内作品重复");
    if (c.gameIds.some((gameId) => !profiles.has(gameId))) throw new Error("合集成员缺少个人档案");
  }
  if (b.playEvents.some((e) => !profiles.has(e.gameId))) throw new Error("游玩记录缺少个人档案");
  const populatedItems = new Set(b.contents.map((c) => c.libraryItemId));
  for (const i of b.items) if (!populatedItems.has(i.id)) throw new Error("库条目缺少内容");
  for (const c of b.contents)
    if (!profiles.has(releaseMap.get(c.releaseId)!)) throw new Error("库内容缺少个人档案");
  for (const relation of [...b.relations, ...b.relationHistory]) {
    for (const gameId of [relation.sourceGameId, relation.targetGameId]) {
      ref("games", gameId);
      if (!profiles.has(gameId)) throw new Error("作品关系缺少个人档案");
    }
  }
  const steamKeys = new Set<string>();
  for (const link of b.steamLinks) {
    ref("games", link.gameId);
    ref("items", link.libraryItemId);
    if (!profiles.has(link.gameId)) throw new Error("Steam 关联缺少个人档案");
    const key = JSON.stringify([link.steamId, link.appid]);
    if (steamKeys.has(key)) throw new Error("Steam AppID 关联重复");
    steamKeys.add(key);
    if (!ownedGames.has(JSON.stringify([link.libraryItemId, link.gameId])))
      throw new Error("Steam 关联缺少对应拥有内容");
  }
  for (const rule of b.steamIgnores) {
    const key = JSON.stringify([rule.steamId, rule.appid]);
    if (steamKeys.has(key)) throw new Error("Steam 忽略规则与其他规则或已有关联重复");
    steamKeys.add(key);
  }
  validateRelationGraph(b.relations);
  validateRelationHistory(b.relations, b.relationHistory);
  validateFieldHistory(
    b.fieldHistory,
    new Map(b.games.map((g) => [g.id, g])),
    new Map(b.profiles.map((p) => [p.gameId, p.overridesJson])),
  );
}
export async function exportBackup(userId: string): Promise<Backup> {
  // 同一事务取得一致性快照，不包含管理员密码、会话或认证配置。
  return db.$transaction(async (tx) => {
    const profiles = await tx.userGameProfile.findMany({
      where: { userId },
      include: { metadata: true },
    });
    const gameIds = profiles.map((p) => p.gameId);
    const games = await tx.game.findMany({ where: { id: { in: gameIds } } });
    const releases = await tx.release.findMany({ where: { gameId: { in: gameIds } } });
    const editions = await tx.edition.findMany({
      where: { releaseId: { in: releases.map((r) => r.id) } },
    });
    const items = await tx.libraryItem.findMany({ where: { userId } });
    const contents = await tx.libraryItemContent.findMany({
      where: { libraryItemId: { in: items.map((i) => i.id) } },
    });
    const relationWhere = { userId, sourceGameId: { in: gameIds }, targetGameId: { in: gameIds } };
    const relations = await tx.gameRelation.findMany({ where: relationWhere });
    const relationHistory = await tx.gameRelationEvent.findMany({ where: relationWhere });
    const history = await tx.profileFieldHistory.findMany({
      where: { metadata: { profile: { userId } } },
    });
    const profilesByGame = new Map(profiles.map((p) => [p.gameId, p]));
    const gamesById = new Map(games.map((g) => [g.id, g]));
    const gamesByProfile = new Map(profiles.map((p) => [p.id, p.gameId]));
    return backupSchema.parse({
      format: "gameshelf",
      schema_version: 7,
      exportedAt: new Date().toISOString(),
      platforms: await tx.platform.findMany(),
      stores: await tx.store.findMany(),
      games: games.map((g) => {
        const effective = profilesByGame.get(g.id)?.metadata ?? g;
        return {
          id: g.id,
          ...metadataOf(effective),
          createdAt: g.createdAt.toISOString(),
          updatedAt: effective.updatedAt.toISOString(),
        };
      }),
      releases,
      editions,
      items: items.map(({ userId, ...i }) => ({ ...i, createdAt: i.createdAt.toISOString() })),
      contents,
      profiles: profiles.map(({ userId, metadata, screenshotsJson, storeLinksJson, ...p }) => ({
        ...p,
        screenshots: parseList<Screenshot>(screenshotsJson),
        storeLinks: parseList<StoreLink>(storeLinksJson),
        rating: fromStoredScore(p.rating),
        overridesJson: encodeLocks(
          lockedFields(p.overridesJson),
          metadata ?? gamesById.get(p.gameId)!,
        ),
      })),
      relations: relations.map(({ userId, ...r }) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
      relationHistory: relationHistory.map(({ userId, ...e }) => ({
        ...e,
        createdAt: e.createdAt.toISOString(),
      })),
      steamLinks: (await tx.steamImportLink.findMany({ where: { userId } })).map(
        ({ userId, ...link }) => ({
          ...link,
          appid: Number(link.appid),
          createdAt: link.createdAt.toISOString(),
        }),
      ),
      steamIgnores: (await tx.steamIgnore.findMany({ where: { userId } })).map(
        ({ userId, ...rule }) => ({
          ...rule,
          appid: Number(rule.appid),
          createdAt: rule.createdAt.toISOString(),
        }),
      ),
      playEvents: (
        await tx.playEvent.findMany({
          where: { userId },
          orderBy: [{ date: "asc" }, { id: "asc" }],
        })
      ).map(({ userId, ...e }) => ({ ...e, createdAt: e.createdAt.toISOString() })),
      collections: (
        await tx.gameCollection.findMany({
          where: { userId },
          select: {
            id: true,
            name: true,
            members: { select: { gameId: true }, orderBy: { gameId: "asc" } },
          },
        })
      ).map(({ members, ...c }) => ({ ...c, gameIds: members.map((m) => m.gameId) })),
      fieldHistory: history.map((e) => serializeFieldEvent(e, gamesByProfile.get(e.profileId)!)),
    });
  });
}
export async function restoreBackup(b: Backup, userId: string) {
  validateReferences(b);
  // 忽略文件中对象键与实体排列顺序，让同一份内容可幂等重试。
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value))
      return [...value]
        .sort((a, b) => String(a.id ?? a).localeCompare(String(b.id ?? b)))
        .map(canonical);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, canonical(v)]),
      );
    return value;
  };
  const importId = hashToken(userId + JSON.stringify(canonical({ ...b, exportedAt: "" })));
  const compatibleIds = [importId];
  // Files from older versions gain empty fields; keep their original identity.
  const fitsV6 = b.profiles.every(
    (p) => !p.screenshots.length && !p.storeLinks.length && !p.availability,
  );
  const v6 = {
    ...b,
    schema_version: 6,
    profiles: b.profiles.map(({ screenshots, storeLinks, availability, ...p }) => p),
  };
  if (fitsV6)
    compatibleIds.push(hashToken(userId + JSON.stringify(canonical({ ...v6, exportedAt: "" }))));
  const fitsV5 =
    fitsV6 &&
    !b.playEvents.length &&
    b.profiles.every(
      (p) =>
        !p.wishlist &&
        !p.wishPriority &&
        !p.hltbUrl &&
        p.hltbMain === null &&
        p.hltbExtras === null &&
        p.hltbComplete === null &&
        (p.rating === null || (p.rating >= 2 && Number.isInteger(p.rating / 2))),
    ) &&
    b.items.every((i) => i.priceMinor === null && !i.currency && !i.acquiredAt);
  const { playEvents: _events, ...withoutEvents } = v6;
  const v5 = {
    ...withoutEvents,
    schema_version: 5,
    profiles: v6.profiles.map(
      ({ wishlist, wishPriority, hltbUrl, hltbMain, hltbExtras, hltbComplete, ...p }) => ({
        ...p,
        rating: p.rating === null ? null : p.rating / 2,
      }),
    ),
    items: b.items.map(({ priceMinor, currency, acquiredAt, ...i }) => i),
  };
  if (fitsV5)
    compatibleIds.push(hashToken(userId + JSON.stringify(canonical({ ...v5, exportedAt: "" }))));
  const { steamIgnores, collections, ...v4 } = v5;
  const fitsV4 = fitsV5 && !steamIgnores.length && !collections.length;
  if (fitsV4)
    compatibleIds.push(
      hashToken(userId + JSON.stringify(canonical({ ...v4, schema_version: 4, exportedAt: "" }))),
    );
  const { steamLinks, ...v3 } = v4;
  if (fitsV4 && !steamLinks.length)
    compatibleIds.push(
      hashToken(userId + JSON.stringify(canonical({ ...v3, schema_version: 3, exportedAt: "" }))),
    );
  if (fitsV4 && !steamLinks.length && !b.fieldHistory.length) {
    const { fieldHistory, ...v2 } = v3;
    compatibleIds.push(
      hashToken(userId + JSON.stringify(canonical({ ...v2, schema_version: 2, exportedAt: "" }))),
    );
    if (!v2.relations.length && !v2.relationHistory.length) {
      const { relations, relationHistory, ...v1 } = v2;
      compatibleIds.push(
        hashToken(userId + JSON.stringify(canonical({ ...v1, schema_version: 1, exportedAt: "" }))),
      );
    }
  }
  const games = new Map(b.games.map((g) => [g.id, g]));
  const profiles = new Map(b.profiles.map((p) => [p.gameId, p.id]));
  const stats = new Map<string, { revision: number; rawgAttributed: boolean }>();
  for (const e of b.fieldHistory) {
    const previous = stats.get(e.gameId);
    stats.set(e.gameId, {
      revision: Math.max(previous?.revision ?? 0, e.revision),
      rawgAttributed: !!previous?.rawgAttributed || e.source?.provider === "rawg",
    });
  }
  return db.$transaction(
    async (tx) => {
      if (await tx.backupImport.findFirst({ where: { id: { in: compatibleIds }, userId } }))
        return { duplicate: true, games: 0, items: 0, relations: 0 };
      if (
        (await tx.game.count()) ||
        (await tx.libraryItem.count()) ||
        (await tx.steamIgnore.count()) ||
        (await tx.gameCollection.count())
      )
        throw new Error("恢复要求空库，请先导出当前数据或使用新实例");
      await tx.platform.deleteMany();
      await tx.store.deleteMany();
      await tx.platform.createMany({ data: b.platforms });
      await tx.store.createMany({ data: b.stores });
      await tx.game.createMany({
        data: b.games.map((g) => ({ ...g, searchText: searchTextOf(g) })),
      });
      await tx.release.createMany({ data: b.releases });
      await tx.edition.createMany({ data: b.editions });
      await tx.libraryItem.createMany({ data: b.items.map((i) => ({ ...i, userId })) });
      await tx.libraryItemContent.createMany({ data: b.contents });
      await tx.userGameProfile.createMany({
        data: b.profiles.map(({ screenshots, storeLinks, ...p }) => ({
          ...p,
          rating: toStoredScore(p.rating),
          screenshotsJson: JSON.stringify(screenshots),
          storeLinksJson: JSON.stringify(storeLinks),
          userId,
        })),
      });
      await tx.userGameMetadata.createMany({
        data: b.profiles.map((p) => {
          const g = games.get(p.gameId)!;
          return {
            profileId: p.id,
            ...metadataOf(g),
            searchText: searchTextOf(g),
            updatedAt: new Date(g.updatedAt),
            ...stats.get(g.id),
          };
        }),
      });
      await tx.profileFieldHistory.createMany({
        data: b.fieldHistory.map((e) => fieldEventData(e, profiles.get(e.gameId)!)),
      });
      await tx.gameRelation.createMany({ data: b.relations.map((r) => ({ ...r, userId })) });
      await tx.gameRelationEvent.createMany({
        data: b.relationHistory.map((e) => ({ ...e, userId })),
      });
      await tx.steamImportLink.createMany({
        data: b.steamLinks.map((link) => ({ ...link, appid: BigInt(link.appid), userId })),
      });
      await tx.steamIgnore.createMany({
        data: b.steamIgnores.map((rule) => ({ ...rule, appid: BigInt(rule.appid), userId })),
      });
      await tx.gameCollection.createMany({
        data: b.collections.map(({ id, name }) => ({ id, name, userId })),
      });
      await tx.playEvent.createMany({
        data: b.playEvents.map((e) => ({ ...e, createdAt: new Date(e.createdAt), userId })),
      });
      await tx.collectionMember.createMany({
        data: b.collections.flatMap((c) =>
          c.gameIds.map((gameId) => ({ userId, collectionId: c.id, gameId })),
        ),
      });
      await tx.steamAuthAttempt.deleteMany({ where: { userId } });
      await tx.steamImportPreview.deleteMany({ where: { userId } });
      await tx.steamAccount.deleteMany({ where: { userId } });
      await tx.backupImport.create({ data: { id: importId, userId } });
      return {
        duplicate: false,
        games: b.games.length,
        items: b.items.length,
        relations: b.relations.length,
      };
    },
    { timeout: 30000 },
  );
}
