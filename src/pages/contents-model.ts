// Pure helpers of the browsing of a version (contents.tsx; #1446): how an entry's mode, type and
// name are shown, how a hidden path is coloured, and the names of what is downloaded.

import type { LayerEntry } from "@/api/types";

/** The ls -l form of an entry's mode: a type letter, then rwx three times (setuid, setgid and the
 * sticky bit as s, s and t). */
export function modeString(mode: number, type: string): string {
  const kind = { dir: "d", symlink: "l", hardlink: "-", char: "c", block: "b", fifo: "p" }[type] ?? "-";
  const bit = (n: number, c: string) => (mode & n ? c : "-");
  const exec = (x: number, special: number, set: string, unset: string) =>
    mode & special ? (mode & x ? set : unset) : bit(x, "x");
  return (
    kind +
    bit(0o400, "r") + bit(0o200, "w") + exec(0o100, 0o4000, "s", "S") +
    bit(0o040, "r") + bit(0o020, "w") + exec(0o010, 0o2000, "s", "S") +
    bit(0o004, "r") + bit(0o002, "w") + exec(0o001, 0o1000, "t", "T")
  );
}

/** The last component of a stored path, which may end in a slash: what a download is named. */
export function baseName(path: string): string {
  const parts = path.split("/").filter((p) => p !== "" && p !== "." && p !== "..");
  return parts.at(-1) ?? "file";
}

/** The badge tone of a way a path is hidden: a whiteout deletes, an opaque directory hides a
 * whole directory, a later entry replaces. */
export function howTone(how: string): "danger" | "warning" | "neutral" {
  return how === "whiteout" ? "danger" : how === "opaque" ? "warning" : "neutral";
}

/** What a layer is called: its title, else the short form of its digest. */
export function layerName(l: Pick<LayerEntry, "title" | "digest">): string {
  return l.title || l.digest.replace(/^sha256:/, "").slice(0, 12);
}

/** The file name of a layer downloaded: its title, else its digest with the extension its media
 * type says; decompressed, the tar inside it. */
export function layerFileName(l: Pick<LayerEntry, "title" | "digest" | "mediaType">, decompressed: boolean): string {
  const hex = l.digest.replace(/^sha256:/, "");
  if (decompressed) {
    const t = l.title?.replace(/\.(gz|zst)$/, "").replace(/\.t(gz|zst)$/, ".tar");
    return t || `${hex.slice(0, 12)}.tar`;
  }
  if (l.title) return baseName(l.title);
  const ext = l.mediaType.endsWith("+gzip") || l.mediaType.endsWith(".gzip") ? ".tar.gz" : l.mediaType.endsWith("+zstd") ? ".tar.zst" : l.mediaType.endsWith("tar") ? ".tar" : "";
  return `${hex.slice(0, 12)}${ext}`;
}

/** The file name of a version's archive: name-version.oci.tar, its slashes and colons as _. */
export function archiveName(name: string, version: string): string {
  return `${name.replaceAll("/", "_")}-${version.replaceAll(":", "_")}.oci.tar`;
}
