import { playQueue, startPlaying } from "@/lib/play-queue";
import { collectionOverview } from "@/lib/collection-overview";
import { playJournal } from "@/lib/play-journal";
import { batchUpdate } from "@/lib/batch";
import { listWishlist, setWishPriority } from "@/lib/wishlist";
import {
  listCollections,
  saveCollection,
  deleteCollection,
  setMembership,
} from "@/lib/collections";
import { body, result, type UserContext } from "./http";

/** Play queue, collection overview and user-defined collections. */
export async function handleCollections({ req, path, key, method, user }: UserContext) {
  if (key === "play-queue" && method === "GET") return result(await playQueue(user.id));
  if (key === "play-queue/start" && method === "POST")
    return result(await startPlaying(user.id, await body(req)));
  if (key === "overview" && method === "GET") return result(await collectionOverview(user.id));
  if (key === "games/batch" && method === "POST")
    return result(await batchUpdate(user.id, await body(req)));
  if (key === "wishlist" && method === "GET") return result(await listWishlist(user.id));
  if (path[0] === "wishlist" && path.length === 2 && method === "PUT")
    return result(await setWishPriority(user.id, path[1], await body(req)));
  if (key === "journal" && method === "GET") return result(await playJournal(user.id));
  if (key === "collections" && method === "GET")
    return result(
      await listCollections(user.id, req.nextUrl.searchParams.get("game") ?? undefined),
    );
  if (key === "collections" && method === "POST")
    return result(await saveCollection(user.id, null, await body(req)), 201);
  if (path[0] === "collections" && path.length === 2) {
    if (method === "PUT") return result(await saveCollection(user.id, path[1], await body(req)));
    if (method === "DELETE") return result(await deleteCollection(user.id, path[1]));
  }
  if (
    path[0] === "collections" &&
    path[2] === "games" &&
    path.length === 4 &&
    (method === "PUT" || method === "DELETE")
  )
    return result(await setMembership(user.id, path[1], path[3], method === "PUT"));
  return null;
}
