// The browsing routes of a version (#1446; docs/api.md, Browse a version, of the server): the
// queries of its layers, the entries of a layer, the merged view of an image and what it hides,
// and the downloads of a layer, a file and the whole version. A download carries the session's
// credentials, so it is fetched and saved, never a plain link.

import { queryOptions } from "@tanstack/react-query";

import { ApiError, apiGet, apiGetBytes, apiGetBytesOrAccepted, apiPath } from "./client";
import { pollsAllowed } from "./idle";
import type { EntryList, HiddenList, LayerList, TreeList } from "./types";

/** Where a version is browsed: its repo, its name (in an oci repo the repository path below the
 * repo), its version (in an oci repo a tag or a digest), and the variant or the platform. */
export type BrowseTarget = {
  format: string;
  repo: string;
  name: string;
  version: string;
  variant?: string;
  platform?: string;
};

function versionPath(t: BrowseTarget, ...rest: string[]) {
  return apiPath("repos", t.format, t.repo, "packages", t.name, "versions", t.version, ...rest);
}

function scope(t: BrowseTarget): Record<string, string | undefined> {
  return { variant: t.variant, platform: t.platform };
}

function key(t: BrowseTarget, ...rest: (string | undefined)[]) {
  return ["repos", t.format, t.repo, "package", t.name, "versions", t.version, "browse", t.variant ?? "", t.platform ?? "", ...rest];
}

/** The answer of a route that reads a layer's table of contents while the server reads a layer
 * over browse.syncSize in the background: 202 {"state": "building"} (docs/api.md, Browse a
 * version). A query asks again every retryAfter seconds until it is done; a download says so. */
export class BuildingError extends Error {
  readonly retryAfter: number;
  constructor(retryAfter: number) {
    super(`The server is reading this layer for the first time. Try again in ${retryAfter} seconds.`);
    this.name = "BuildingError";
    this.retryAfter = retryAfter;
  }
}

/** v, or a BuildingError when v is the answer of a layer being read. */
export function built<T>(v: T): T {
  if (typeof v === "object" && v !== null && (v as { state?: unknown }).state === "building") throw new BuildingError(5);
  return v;
}

/** How long a layer being read is asked again for: a pass in the background lasts two hours at
 * most, and an hour of polls every 5 seconds covers a layer of tens of gigabytes. */
const maxBuildingPolls = 720;

/** The retries of a query of a table of contents: a layer being read is asked again every
 * retryAfter while someone is there (a poll would keep an idle sign-in alive, src/api/idle.ts),
 * anything else as every query (src/main.tsx). */
export const whileBuilding = {
  retry: (count: number, err: Error) =>
    err instanceof BuildingError ? count < maxBuildingPolls && pollsAllowed() : !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 1,
  retryDelay: (count: number, err: Error) => (err instanceof BuildingError ? err.retryAfter * 1000 : Math.min(1000 * 2 ** count, 30_000)),
};

/** The config and the layers of the manifest, or an index's manifests without a platform. */
export const layersQuery = (t: BrowseTarget) =>
  queryOptions({
    queryKey: key(t, "layers"),
    queryFn: ({ signal }) => apiGet<LayerList>(versionPath(t, "layers"), scope(t), signal),
    staleTime: 60_000,
  });

/** A page of a layer's entries as the archive stores them. */
export const entriesQuery = (t: BrowseTarget, layer: string, cursor: string | undefined) =>
  queryOptions({
    queryKey: key(t, "entries", layer, cursor),
    queryFn: async ({ signal }) => built(await apiGet<EntryList>(versionPath(t, "layers", layer, "entries"), { ...scope(t), cursor }, signal)),
    staleTime: Infinity, // a layer's digest names it
    ...whileBuilding,
  });

/** A page of the merged view of an image, the names starting with prefix. */
export const treeQuery = (t: BrowseTarget, prefix: string | undefined, cursor: string | undefined) =>
  queryOptions({
    queryKey: key(t, "tree", prefix, cursor),
    queryFn: async ({ signal }) => built(await apiGet<TreeList>(versionPath(t, "tree"), { ...scope(t), prefix, cursor }, signal)),
    staleTime: 60_000,
    ...whileBuilding,
  });

/** A page of what the layers hold that the merged view hides. */
export const hiddenQuery = (t: BrowseTarget, cursor: string | undefined) =>
  queryOptions({
    queryKey: key(t, "hidden", cursor),
    queryFn: async ({ signal }) => built(await apiGet<HiddenList>(versionPath(t, "hidden"), { ...scope(t), cursor }, signal)),
    staleTime: 60_000,
    ...whileBuilding,
  });

/** The bytes of a file's answer; a BuildingError while the server reads its layer: no file is
 * saved holding the 202's JSON. */
export function fileBytes(answer: { bytes: Uint8Array } | { accepted: number }): Uint8Array {
  if ("accepted" in answer) throw new BuildingError(answer.accepted);
  return answer.bytes;
}

/** Saves bytes as a file named name, through a link to an object URL. */
export function saveBytes(bytes: Uint8Array, name: string, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The entry of a layer by its index, as the layer holds it. */
export async function downloadEntry(t: BrowseTarget, layer: string, entry: number, name: string) {
  saveBytes(fileBytes(await apiGetBytesOrAccepted(versionPath(t, "layers", layer, "file"), { ...scope(t), entry: String(entry) })), name);
}

/** A path as the image shows it. */
export async function downloadTreeFile(t: BrowseTarget, path: string, name: string) {
  saveBytes(fileBytes(await apiGetBytesOrAccepted(versionPath(t, "tree", "file"), { ...scope(t), path })), name);
}

/** A layer as it is stored, or the tar inside it when decompress. */
export async function downloadLayer(t: BrowseTarget, layer: string, name: string, decompress: boolean) {
  const bytes = await apiGetBytes(versionPath(t, "layers", layer), { ...scope(t), decompress: decompress ? "true" : undefined });
  saveBytes(bytes, name, decompress ? "application/x-tar" : "application/octet-stream");
}

/** The version whole as an OCI image layout in a tar. */
export async function downloadArchive(t: BrowseTarget, name: string) {
  saveBytes(await apiGetBytes(versionPath(t, "archive"), scope(t)), name, "application/x-tar");
}
