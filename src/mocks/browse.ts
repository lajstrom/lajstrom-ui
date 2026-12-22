// The mock of the browsing routes (#1446; docs/api.md, Browse a version, of the server): an image
// acme/web of the oci repo internal, three layers that hide what they added (a .env deleted, a
// directory emptied, a file replaced), its tags 1.4.0 and latest and the index multi; and every
// version of the format repos, whose tar layers hold a few files. The merged view and what it
// hides are computed here as the server's archive.Merge computes them.

import type { EntryList, HiddenEntry, HiddenList, LayerEntry, LayerFile, LayerList, TreeEntry, TreeList } from "@/api/types";

import type { ManifestList } from "@/api/types";

/** A file of a mock layer: its entry, and its bytes when it is a file. */
type MockEntry = { path: string; type: LayerFile["type"]; data?: string; link?: string; mode?: number };

type MockLayer = { digest: string; mediaType: string; title?: string; entries: MockEntry[] };

/** A deterministic sha256-shaped digest of s, for the mock only. */
export function mockDigest(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let out = "";
  for (let round = 0; round < 8; round++) {
    for (let i = 0; i < s.length; i++) {
      h1 = Math.imul(h1 ^ s.charCodeAt(i), 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (s.charCodeAt(i) + round), 0x85ebca6b) >>> 0;
    }
    out += ((h1 ^ h2) >>> 0).toString(16).padStart(8, "0");
  }
  return "sha256:" + out;
}

const gzip = "application/vnd.oci.image.layer.v1.tar+gzip";

const webLayers: MockLayer[] = [
  {
    digest: mockDigest("web base"),
    mediaType: gzip,
    entries: [
      { path: "etc/", type: "dir" },
      { path: "etc/os-release", type: "file", data: 'NAME="Acme Linux"\nVERSION_ID=3.21\n' },
      { path: "bin/", type: "dir" },
      { path: "bin/busybox", type: "file", data: "\u007fELF busybox", mode: 0o755 },
      { path: "bin/sh", type: "symlink", link: "/bin/busybox" },
      { path: "bin/ash", type: "hardlink", link: "bin/busybox" },
    ],
  },
  {
    digest: mockDigest("web app"),
    mediaType: gzip,
    entries: [
      { path: "app/", type: "dir" },
      { path: "app/.env", type: "file", data: "DATABASE_URL=postgres://app:s3cret@db/app\nSTRIPE_KEY=sk_live_mock\n" },
      { path: "app/main", type: "file", data: "\u007fELF web", mode: 0o755 },
      { path: "etc/app.conf", type: "file", data: "port=80\ndebug=true\n" },
      { path: "tmp/", type: "dir" },
      { path: "tmp/build.log", type: "file", data: "go build ./...\nusing token ghp_mock_build_token\n" },
    ],
  },
  {
    digest: mockDigest("web cleanup"),
    mediaType: gzip,
    entries: [
      { path: "app/.wh..env", type: "file", data: "" },
      { path: "tmp/.wh..wh..opq", type: "file", data: "" },
      { path: "etc/app.conf", type: "file", data: "port=8080\n" },
    ],
  },
];

const webConfig = { digest: mockDigest("web config"), mediaType: "application/vnd.oci.image.config.v1+json", size: 1204 };
const webManifest = mockDigest("web manifest");
const webIndex = mockDigest("web index");

/** The images of the mock: repo name, path and tag. */
function imageOf(repo: string, path: string, ref: string): "manifest" | "index" | null {
  if (repo !== "internal" || path !== "acme/web") return null;
  if (ref === "1.4.0" || ref === "latest" || ref === "big" || ref === webManifest) return "manifest";
  if (ref === "multi" || ref === webIndex) return "index";
  return null;
}

function whiteoutOf(path: string): LayerFile["whiteout"] | undefined {
  const base = path.replace(/\/$/, "").split("/").at(-1) ?? "";
  if (base === ".wh..wh..opq") return "opaque";
  if (base.startsWith(".wh.")) return "file";
  return undefined;
}

function sizeOf(e: MockEntry): number {
  return e.type === "file" ? new TextEncoder().encode(e.data ?? "").length : 0;
}

function layerFile(e: MockEntry, index: number): LayerFile {
  const file: LayerFile = {
    index,
    path: e.path,
    type: e.type,
    size: sizeOf(e),
    mode: e.mode ?? (e.type === "dir" ? 0o755 : e.type === "symlink" ? 0o777 : 0o644),
    mtime: "2026-12-01T10:00:00Z",
    uid: 0,
    gid: 0,
  };
  if (e.link) file.linkTarget = e.link;
  const w = whiteoutOf(e.path);
  if (w) file.whiteout = w;
  return file;
}

function layerEntry(l: MockLayer, index: number): LayerEntry {
  const size = l.entries.reduce((n, e) => n + 512 + Math.ceil(sizeOf(e) / 512) * 512, 1024);
  return { index, digest: l.digest, mediaType: l.mediaType, size, title: l.title, archive: kindOf(l.mediaType, l.title) };
}

const zipExtensions = [".zip", ".jar", ".war", ".ear", ".aar", ".whl", ".nupkg", ".snupkg", ".vsix"];

/** The kind the server reads a layer as (kindOf of its internal/api): by the media type, then by
 * the extension of the title; null for a blob. */
export function kindOf(mediaType: string, title?: string): LayerEntry["archive"] {
  const mt = mediaType.replace(/\+encrypted$/, "");
  if (mt.endsWith("tar+gzip") || mt.endsWith(".tar.gzip")) return "tar+gzip";
  if (mt.endsWith("tar+zstd")) return "tar+zstd";
  if (mt.endsWith(".tar") || mt.endsWith("+tar") || mt === "application/x-tar") return "tar";
  if (mt.endsWith("+zip") || mt.endsWith(".zip") || mt === "application/zip" || mt === "application/java-archive") return "zip";
  const t = (title ?? "").toLowerCase();
  if (t.endsWith(".tar.gz") || t.endsWith(".tgz")) return "tar+gzip";
  if (t.endsWith(".tar.zst") || t.endsWith(".tzst")) return "tar+zstd";
  if (t.endsWith(".tar")) return "tar";
  if (zipExtensions.some((ext) => t.endsWith(ext))) return "zip";
  return null;
}

/** The entries of a format version's layer, by the kind it is read as: a tar holds a README and a
 * LICENSE below <name>-<version>/; a wheel its module and its dist-info; a jar its manifest and a
 * class; another zip a README. A blob has none. */
function entriesOf(kind: LayerEntry["archive"], title: string, name: string, version: string): MockEntry[] {
  const dir = `${name.replaceAll("/", "-").replace(/^@/, "")}-${version}`;
  const mod = name.replace(/^@/, "").replaceAll(/[-/.]/g, "_").toLowerCase();
  if (kind === null) return [];
  if (kind !== "zip") {
    return [
      { path: `${dir}/`, type: "dir" },
      { path: `${dir}/README.md`, type: "file", data: `# ${name}\n\nVersion ${version}.\n` },
      { path: `${dir}/LICENSE`, type: "file", data: "Apache License 2.0\n" },
    ];
  }
  if (title.endsWith(".whl")) {
    return [
      { path: `${mod}/__init__.py`, type: "file", data: `__version__ = "${version}"\n` },
      { path: `${mod}-${version}.dist-info/METADATA`, type: "file", data: `Metadata-Version: 2.1\nName: ${name}\nVersion: ${version}\n` },
      { path: `${mod}-${version}.dist-info/RECORD`, type: "file", data: `${mod}/__init__.py,,\n` },
    ];
  }
  if (/\.(jar|war|ear|aar)$/.test(title)) {
    return [
      { path: "META-INF/", type: "dir" },
      { path: "META-INF/MANIFEST.MF", type: "file", data: `Manifest-Version: 1.0\nImplementation-Version: ${version}\n` },
      { path: `${mod.replaceAll("_", "/")}/App.class`, type: "file", data: "\u00ca\u00fe\u00ba\u00be" },
    ];
  }
  return [{ path: "README.md", type: "file", data: `# ${name} ${version}\n` }];
}

/** The layers of a format version, each with the entries of entriesOf. */
function formatLayers(m: ManifestList["manifests"][number], name: string, version: string): MockLayer[] {
  const manifest = m.manifest as { layers?: { digest: string; mediaType: string; annotations?: Record<string, string> }[] };
  return (manifest.layers ?? []).map((l) => {
    const title = l.annotations?.["org.opencontainers.image.title"];
    return { digest: l.digest, mediaType: l.mediaType, title, entries: entriesOf(kindOf(l.mediaType, title), (title ?? "").toLowerCase(), name, version) };
  });
}

/** Where a browsing request is: the layers of its manifest, or the index's manifests. */
export type Browsed = { layers: MockLayer[]; list: LayerList; big?: boolean } | { index: LayerList };

/** How long the mock reads a layer of the image acme/web:big in the background, as the server
 * reads one over browse.syncSize: its tables of contents answer 202 until then. */
export const BIG_READ_MS = 4000;

const firstAsked = new Map<string, number>();

/** The seconds left before the table of contents of key is read, the first request for it starting
 * the read; null once it is. */
export function stillReading(key: string, now = Date.now()): number | null {
  const since = firstAsked.get(key) ?? now;
  firstAsked.set(key, since);
  const left = since + BIG_READ_MS - now;
  return left > 0 ? Math.ceil(left / 1000) : null;
}

export function browse(
  format: string,
  repo: string,
  name: string,
  version: string,
  variant: string | null,
  platform: string | null,
  manifests: (variant: string | null) => ManifestList | null,
): Browsed | { error: 400 | 404; message: string } {
  if (format === "oci") {
    const kind = imageOf(repo, name, version);
    if (!kind) return { error: 404, message: `the registry does not have ${name}:${version} in oci/${repo}` };
    if (kind === "index" && !platform) {
      return {
        index: {
          variant: "",
          digest: webIndex,
          mediaType: "application/vnd.oci.image.index.v1+json",
          manifests: [
            { digest: webManifest, mediaType: "application/vnd.oci.image.manifest.v1+json", size: 1610, platform: "linux/amd64" },
            { digest: webManifest, mediaType: "application/vnd.oci.image.manifest.v1+json", size: 1610, platform: "linux/arm64/v8" },
          ],
        },
      };
    }
    if (kind === "index" && !["linux/amd64", "linux/arm64", "linux/arm64/v8"].includes(platform!)) {
      return { error: 404, message: `the index ${webIndex} has no manifest for ${platform} (it has linux/amd64, linux/arm64/v8)` };
    }
    return {
      layers: webLayers,
      big: version === "big",
      list: {
        variant: kind === "index" ? platform! : "",
        digest: webManifest,
        mediaType: "application/vnd.oci.image.manifest.v1+json",
        config: { index: -1, ...webConfig, archive: null },
        layers: webLayers.map(layerEntry),
      },
    };
  }
  const list = manifests(variant);
  if (!list) return { error: 404, message: `version ${version} of ${name} not found` };
  if (list.manifests.length !== 1) {
    return { error: 400, message: `variant: the version has ${list.manifests.length} variants (${list.manifests.map((m) => JSON.stringify(m.variant)).join(", ")}); name one` };
  }
  const m = list.manifests[0]!;
  const layers = formatLayers(m, name, version);
  return {
    layers,
    list: {
      variant: m.variant,
      digest: m.digest,
      mediaType: m.mediaType,
      config: { index: -1, digest: mockDigest("{}"), mediaType: "application/vnd.oci.empty.v1+json", size: 2, archive: null },
      layers: layers.map(layerEntry),
    },
  };
}

/** A page of the entries of the layer digest: the next is the index after the page. */
export function entries(layers: MockLayer[], digest: string, cursor: string | null, limit: number): EntryList | null {
  const l = layers.find((x) => x.digest === digest);
  if (!l) return null;
  const start = cursor ? Number(atob(cursor)) : 0;
  const all = l.entries.map(layerFile);
  const page = all.slice(start, start + limit);
  return { entries: page, next: start + limit < all.length ? btoa(String(start + limit)) : undefined };
}

/** The bytes of an entry of a layer: by its index, or by its path (the last of that path); a
 * hardlink's target's. */
export function entryBytes(layers: MockLayer[], digest: string, entry: number | null, path: string | null): string | { error: 404 | 409; message: string } {
  const l = layers.find((x) => x.digest === digest);
  if (!l) return { error: 404, message: `the manifest has no layer ${digest}` };
  let i = entry ?? -1;
  if (path !== null) i = l.entries.findLastIndex((e) => e.path === path);
  let e = l.entries[i];
  if (!e) return { error: 404, message: `the layer ${digest} has no ${path !== null ? JSON.stringify(path) : `entry ${entry}`}` };
  if (e.type === "hardlink") e = l.entries.slice(0, i).findLast((x) => x.type === "file" && x.path === e!.link) ?? e;
  if (e.type !== "file") return { error: 409, message: `the entry ${i} of the layer ${digest} is a ${e.type}${e.link ? ` to "${e.link}"` : ""}` };
  return e.data ?? "";
}

/** The name a stored path has in the merged view. */
function nameOf(p: string): string {
  const parts: string[] = [];
  for (const c of p.split("/")) {
    if (c === "" || c === ".") continue;
    if (c === "..") parts.pop();
    else parts.push(c);
  }
  return parts.join("/");
}

const parentOf = (n: string) => (n.includes("/") ? n.slice(0, n.lastIndexOf("/")) : ".");

/** The merged view and what it hides, as archive.Merge of the server computes them. */
export function merge(layers: MockLayer[]): { tree: TreeEntry[]; hidden: HiddenEntry[] } {
  type At = { layer: number; entry: LayerFile };
  const cur = new Map<string, At>();
  const hidden: HiddenEntry[] = [];
  const hide = (name: string, at: At, by: number, how: HiddenEntry["how"]) => {
    hidden.push({ path: name, layer: at.layer, hiddenBy: by, how, entry: at.entry.index, type: at.entry.type, size: at.entry.size });
    cur.delete(name);
  };
  layers.forEach((l, li) => {
    const files = l.entries.map(layerFile);
    const gone = new Set<string>();
    const opaque = new Set<string>();
    for (const f of files) {
      const n = nameOf(f.path);
      if (f.whiteout === "file") gone.add((parentOf(n) === "." ? "" : parentOf(n) + "/") + n.split("/").at(-1)!.slice(4));
      if (f.whiteout === "opaque") opaque.add(parentOf(n));
    }
    for (const [name, at] of [...cur].sort()) {
      if (gone.has(name)) {
        hide(name, at, li, "whiteout");
        continue;
      }
      for (let a = parentOf(name); ; a = parentOf(a)) {
        if (gone.has(a)) {
          hide(name, at, li, "whiteout");
          break;
        }
        if (opaque.has(a)) {
          hide(name, at, li, "opaque");
          break;
        }
        if (a === ".") break;
      }
    }
    for (const f of files) {
      const n = nameOf(f.path);
      if (f.whiteout || n === "") continue;
      const prev = cur.get(n);
      if (prev && (prev.entry.type !== "dir" || f.type !== "dir")) hide(n, prev, li, "replaced");
      cur.set(n, { layer: li, entry: f });
    }
  });
  hidden.sort((a, b) => (a.path === b.path ? a.layer - b.layer : a.path < b.path ? -1 : 1));
  const tree = [...cur].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, at]) => ({ ...at.entry, name, layer: at.layer }));
  return { tree, hidden };
}

/** A page of the merged view: the names starting with prefix, after the cursor's name. */
export function treePage(layers: MockLayer[], prefix: string | null, cursor: string | null, limit: number): TreeList {
  const after = cursor ? atob(cursor) : "";
  const all = merge(layers).tree.filter((e) => e.name > after && e.name.startsWith(prefix ?? ""));
  const page = all.slice(0, limit);
  return { entries: page, next: all.length > limit ? btoa(page.at(-1)!.name) : undefined };
}

/** A page of what the merged view hides. */
export function hiddenPage(layers: MockLayer[], cursor: string | null, limit: number): HiddenList {
  const start = cursor ? Number(atob(cursor)) : 0;
  const all = merge(layers).hidden;
  return { hidden: all.slice(start, start + limit), next: start + limit < all.length ? btoa(String(start + limit)) : undefined };
}

/** The bytes of a path as the image shows it. */
export function treeBytes(layers: MockLayer[], path: string): string | { error: 404 | 409; message: string } {
  const at = merge(layers).tree.find((e) => e.name === nameOf(path));
  if (!at) return { error: 404, message: `the image does not show "${path}": …/hidden lists what its layers hide` };
  return entryBytes(layers, layers[at.layer]!.digest, at.index, null);
}

/** A ustar archive of files, for the mock's OCI layout. */
export function tarOf(files: [string, Uint8Array][]): Uint8Array {
  const blocks: Uint8Array[] = [];
  const enc = new TextEncoder();
  for (const [name, data] of files) {
    const h = new Uint8Array(512);
    const put = (s: string, at: number) => h.set(enc.encode(s), at);
    put(name, 0);
    put("0000644\0", 100);
    put("0000000\0", 108);
    put("0000000\0", 116);
    put(data.length.toString(8).padStart(11, "0") + "\0", 124);
    put("15200000000\0", 136);
    put("        ", 148);
    put("0", 156);
    put("ustar\0" + "00", 257);
    let sum = 0;
    for (const b of h) sum += b;
    put(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(h, data, new Uint8Array((512 - (data.length % 512)) % 512));
  }
  blocks.push(new Uint8Array(1024));
  const out = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
  let o = 0;
  for (const b of blocks) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}
