// What a version holds (#1446): its layers and every file in them, as each layer holds it; for an
// image, the files as the image shows them and what its layers hide. The state is in the URL
// query: ?contents= the view, ?layer= the layer browsed, ?platform= the manifest of an index,
// ?prefix= the tree's filter, ?entries=, ?tree= and ?hidden= the cursors.

import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Archive, ArrowLeft, Download, EyeOff, FileArchive, FolderTree, Layers } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  BuildingError,
  downloadArchive,
  downloadEntry,
  downloadLayer,
  downloadTreeFile,
  entriesQuery,
  hiddenQuery,
  layersQuery,
  treeQuery,
  type BrowseTarget,
} from "@/api/browse";
import { ApiError } from "@/api/client";
import type { LayerEntry, LayerFile } from "@/api/types";
import { CursorPagination, ErrorState } from "@/components/common";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CopyText } from "@/components/ui/code-block";
import { Input } from "@/components/ui/input";
import { EmptyState, Segmented, Skeleton } from "@/components/ui/misc";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import { formatBytes, shortDigest } from "@/lib/format";
import { notify } from "@/lib/notices";

import { archiveName, baseName, howTone, layerFileName, layerName, modeString } from "./contents-model";

type View = "layers" | "tree" | "hidden";

type ContentsSearch = {
  contents?: View;
  layer?: string;
  platform?: string;
  prefix?: string;
  entries?: string;
  tree?: string;
  hidden?: string;
};

/** Runs a download, and tells what went wrong when it fails. */
function useDownload() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = (id: string, what: string, fn: () => Promise<void>) => {
    setBusy(id);
    fn()
      .catch((err: unknown) =>
        notify({ tone: "danger", title: `Could not download ${what}`, description: err instanceof Error ? err.message : String(err) }),
      )
      .finally(() => setBusy(null));
  };
  return { busy, run };
}

function DownloadButton({ label, busy, onClick }: { label: string; busy: boolean; onClick: () => void }) {
  return (
    <Tooltip content={label}>
      <Button variant="ghost" size="icon-sm" aria-label={label} disabled={busy} onClick={onClick}>
        <Download />
      </Button>
    </Tooltip>
  );
}

/** The browsing of a version: format and repo, its name and version, and the variant of a format
 * with variants. An image index asks for a platform first. */
export function ContentsCard({ target, image = false }: { target: BrowseTarget; image?: boolean }) {
  const search = useSearch({ strict: false }) as ContentsSearch;
  const navigate = useNavigate();
  const setSearch = (patch: Partial<ContentsSearch>, push = false) =>
    void navigate({ search: ((p: ContentsSearch) => ({ ...p, ...patch })) as never, replace: !push });
  // A version's page opens the card on demand: browsing reads the registry.
  if (!image && !search.contents) {
    return (
      <Card>
        <CardHeader
          icon={<Layers />}
          title="Contents"
          description="Every layer of this version and every file in it, as the layer holds it."
          actions={
            <Button size="sm" onClick={() => setSearch({ contents: "layers" }, true)}>
              <FolderTree /> Browse
            </Button>
          }
        />
      </Card>
    );
  }
  return <OpenContents target={target} image={image} search={search} setSearch={setSearch} />;
}

function OpenContents({
  target, image, search, setSearch,
}: { target: BrowseTarget; image: boolean; search: ContentsSearch; setSearch: (patch: Partial<ContentsSearch>, push?: boolean) => void }) {
  const t: BrowseTarget = { ...target, platform: search.platform ?? target.platform };
  const layers = useQuery(layersQuery(t));
  const view: View = search.contents ?? "layers";
  const { busy, run } = useDownload();

  const archive = (
    <Button
      size="sm"
      disabled={busy === "archive"}
      onClick={() => run("archive", "the archive", () => downloadArchive(t, archiveName(t.name, t.version)))}
    >
      <Archive /> Download as OCI layout
    </Button>
  );

  return (
    <Card>
      <CardHeader
        icon={<Layers />}
        title="Contents"
        description="Every layer and every file in it, as the layer holds it; for an image also as it shows them, and what its layers hide."
        actions={archive}
      />
      <CardBody className="space-y-3">
        {layers.isPending ? (
          <Skeleton className="h-24" />
        ) : layers.isError ? (
          <BrowseError error={layers.error} onRetry={() => void layers.refetch()} />
        ) : layers.data.manifests ? (
          <PlatformPicker manifests={layers.data.manifests} onPick={(platform) => setSearch({ platform }, true)} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented<View>
                aria-label="View"
                value={view}
                onChange={(contents) => setSearch({ contents, layer: undefined, entries: undefined, tree: undefined, hidden: undefined }, true)}
                options={[
                  { value: "layers", label: <><Layers className="size-3" /> Layers</> },
                  ...(image || layers.data.layers!.length > 1
                    ? [
                        { value: "tree" as const, label: <><FolderTree className="size-3" /> As the image shows it</> },
                        { value: "hidden" as const, label: <><EyeOff className="size-3" /> Hidden by later layers</> },
                      ]
                    : []),
                ]}
              />
              {t.platform ? (
                <Badge tone="outline">
                  {t.platform}
                  <button type="button" className="ml-1 cursor-pointer" aria-label="Choose another platform" onClick={() => setSearch({ platform: undefined, layer: undefined }, true)}>
                    ×
                  </button>
                </Badge>
              ) : null}
            </div>
            {view === "layers" && !search.layer ? (
              <LayersTable t={t} layers={layers.data.layers ?? []} busy={busy} run={run} onBrowse={(layer) => setSearch({ layer, entries: undefined }, true)} />
            ) : view === "layers" ? (
              <EntriesView
                t={t}
                layer={(layers.data.layers ?? []).find((l) => l.digest === search.layer)}
                digest={search.layer!}
                cursor={search.entries}
                onCursor={(entries) => setSearch({ entries }, true)}
                onBack={() => setSearch({ layer: undefined, entries: undefined }, true)}
                busy={busy}
                run={run}
              />
            ) : view === "tree" ? (
              <TreeView t={t} prefix={search.prefix} cursor={search.tree} onPrefix={(prefix) => setSearch({ prefix: prefix || undefined, tree: undefined })} onCursor={(tree) => setSearch({ tree }, true)} busy={busy} run={run} layers={layers.data.layers ?? []} />
            ) : (
              <HiddenView t={t} cursor={search.hidden} onCursor={(hidden) => setSearch({ hidden }, true)} busy={busy} run={run} layers={layers.data.layers ?? []} />
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}

/** An error of a browsing route, named for what it means here. */
/** What a view shows while its query waits: the server reading a large layer for the first time
 * (a 202, which the query asks again for), or a skeleton. */
function Pending({ reason }: { reason: unknown }) {
  if (reason instanceof BuildingError) {
    return (
      <EmptyState icon={<Layers />} title="Reading this layer for the first time">
        It is large: the server reads it in the background, and this view loads when it is done.
      </EmptyState>
    );
  }
  return <Skeleton className="h-24" />;
}

function BrowseError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  if (error instanceof ApiError && error.status === 429) {
    return (
      <EmptyState icon={<Layers />} title="The server is reading other layers">
        It reads a few at a time. Try again in {error.retryAfter ?? 5} seconds.
      </EmptyState>
    );
  }
  if (error instanceof ApiError && error.status === 501) {
    return (
      <EmptyState icon={<Layers />} title="Not browsable on this server">
        {error.message}
      </EmptyState>
    );
  }
  return <ErrorState error={error} onRetry={onRetry} />;
}

function PlatformPicker({ manifests, onPick }: { manifests: NonNullable<import("@/api/types").LayerList["manifests"]>; onPick: (p: string) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">An image index: choose the platform to browse.</p>
      <div className="flex flex-wrap gap-2">
        {manifests.map((m) =>
          m.platform ? (
            <Button key={m.digest + m.platform} size="sm" onClick={() => onPick(m.platform!)}>
              {m.platform}
            </Button>
          ) : null,
        )}
      </div>
    </div>
  );
}

type RunProps = { busy: string | null; run: (id: string, what: string, fn: () => Promise<void>) => void };

function LayersTable({ t, layers, onBrowse, busy, run }: { t: BrowseTarget; layers: LayerEntry[]; onBrowse: (digest: string) => void } & RunProps) {
  if (layers.length === 0) return <EmptyState icon={<Layers />} title="No layers" />;
  return (
    <Table>
      <THead>
        <TR>
          <TH className="w-px">#</TH>
          <TH>Layer</TH>
          <TH>Kind</TH>
          <TH className="text-right">Size</TH>
          <TH className="w-px" />
        </TR>
      </THead>
      <TBody>
        {layers.map((l) => (
          <TR key={l.digest + l.index}>
            <TD className="tabular text-muted-foreground">{l.index}</TD>
            <TD className="max-w-[24rem]">
              {l.archive ? (
                <button type="button" className="cursor-pointer truncate font-mono text-[12.5px] underline-offset-2 hover:underline" onClick={() => onBrowse(l.digest)}>
                  {layerName(l)}
                </button>
              ) : (
                <span className="truncate font-mono text-[12.5px]">{layerName(l)}</span>
              )}
              <div>
                <CopyText value={l.digest} display={shortDigest(l.digest)} label="digest" />
              </div>
            </TD>
            <TD className="text-xs whitespace-nowrap text-muted-foreground">
              <Tooltip content={l.mediaType}>
                <span>{l.archive ?? "blob"}</span>
              </Tooltip>
            </TD>
            <TD className="text-right tabular whitespace-nowrap">{formatBytes(l.size)}</TD>
            <TD className="whitespace-nowrap">
              <DownloadButton
                label={`Download layer ${l.index}`}
                busy={busy === `layer ${l.digest}`}
                onClick={() => run(`layer ${l.digest}`, `layer ${l.index}`, () => downloadLayer(t, l.digest, layerFileName(l, false), false))}
              />
              {l.archive === "tar+gzip" || l.archive === "tar+zstd" ? (
                <Tooltip content="Download as .tar">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Download layer ${l.index} decompressed`}
                    disabled={busy === `tar ${l.digest}`}
                    onClick={() => run(`tar ${l.digest}`, `layer ${l.index} as tar`, () => downloadLayer(t, l.digest, layerFileName(l, true), true))}
                  >
                    <FileArchive />
                  </Button>
                </Tooltip>
              ) : null}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

function Truncated({ limit }: { limit: string | undefined }) {
  if (!limit) return null;
  return (
    <p className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning">
      The server stopped reading at browse.{limit}: what follows is only what it read.
    </p>
  );
}

function EntryCells({ e }: { e: LayerFile }) {
  return (
    <>
      <TD className="max-w-[28rem]">
        <span className="block truncate font-mono text-[12.5px]">{e.path}</span>
        {e.linkTarget ? <span className="block truncate font-mono text-[11px] text-muted-foreground">→ {e.linkTarget}</span> : null}
      </TD>
      <TD className="font-mono text-[11px] whitespace-nowrap text-muted-foreground">{modeString(e.mode, e.type)}</TD>
      <TD className="text-right tabular whitespace-nowrap">{e.type === "file" ? formatBytes(e.size) : ""}</TD>
    </>
  );
}

function EntriesView({
  t, layer, digest, cursor, onCursor, onBack, busy, run,
}: { t: BrowseTarget; layer: LayerEntry | undefined; digest: string; cursor: string | undefined; onCursor: (c: string | undefined) => void; onBack: () => void } & RunProps) {
  const page = useQuery(entriesQuery(t, digest, cursor));
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> Layers
        </Button>
        <span className="font-mono text-xs">{layer ? `#${layer.index} ${layerName(layer)}` : shortDigest(digest)}</span>
      </div>
      {page.isPending ? (
        <Pending reason={page.failureReason} />
      ) : page.isError ? (
        <BrowseError error={page.error} onRetry={() => void page.refetch()} />
      ) : (
        <>
          <Truncated limit={page.data.truncated} />
          <Table>
            <THead>
              <TR>
                <TH className="w-px">#</TH>
                <TH>Path</TH>
                <TH>Mode</TH>
                <TH className="text-right">Size</TH>
                <TH className="w-px" />
              </TR>
            </THead>
            <TBody>
              {page.data.entries.map((e) => (
                <TR key={e.index}>
                  <TD className="tabular text-muted-foreground">{e.index}</TD>
                  <EntryCells e={e} />
                  <TD className="whitespace-nowrap">
                    {e.whiteout ? (
                      <Badge tone={howTone("whiteout")}>{e.whiteout === "opaque" ? "opaque dir" : "deletes"}</Badge>
                    ) : e.type === "file" || e.type === "hardlink" ? (
                      <DownloadButton
                        label={`Download ${e.path}`}
                        busy={busy === `entry ${e.index}`}
                        onClick={() => run(`entry ${e.index}`, e.path, () => downloadEntry(t, digest, e.index, baseName(e.path)))}
                      />
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <CursorPagination shown={page.data.entries.length} next={page.data.next} cursor={cursor} onCursor={onCursor} noun="entries" />
        </>
      )}
    </div>
  );
}

function LayerRef({ layers, index }: { layers: LayerEntry[]; index: number }): ReactNode {
  const l = layers[index];
  return (
    <Tooltip content={l ? `${layerName(l)} · ${l.digest}` : `layer ${index}`}>
      <span className="tabular">#{index}</span>
    </Tooltip>
  );
}

function TreeView({
  t, prefix, cursor, onPrefix, onCursor, busy, run, layers,
}: { t: BrowseTarget; prefix: string | undefined; cursor: string | undefined; onPrefix: (p: string) => void; onCursor: (c: string | undefined) => void; layers: LayerEntry[] } & RunProps) {
  const page = useQuery(treeQuery(t, prefix, cursor));
  return (
    <div className="space-y-2">
      <Input aria-label="Path starts with" placeholder="Path starts with…" defaultValue={prefix ?? ""} onChange={(e) => onPrefix(e.target.value)} className="max-w-sm font-mono" />
      {page.isPending ? (
        <Pending reason={page.failureReason} />
      ) : page.isError ? (
        <BrowseError error={page.error} onRetry={() => void page.refetch()} />
      ) : (
        <>
          <Truncated limit={page.data.truncated} />
          <Table>
            <THead>
              <TR>
                <TH>Path</TH>
                <TH>Mode</TH>
                <TH className="text-right">Size</TH>
                <TH>From</TH>
                <TH className="w-px" />
              </TR>
            </THead>
            <TBody>
              {page.data.entries.map((e) => (
                <TR key={e.name}>
                  <EntryCells e={{ ...e, path: e.name }} />
                  <TD className="text-xs text-muted-foreground">
                    <LayerRef layers={layers} index={e.layer} />
                  </TD>
                  <TD>
                    {e.type === "file" || e.type === "hardlink" ? (
                      <DownloadButton
                        label={`Download ${e.name}`}
                        busy={busy === `tree ${e.name}`}
                        onClick={() => run(`tree ${e.name}`, e.name, () => downloadTreeFile(t, e.name, baseName(e.name)))}
                      />
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <CursorPagination shown={page.data.entries.length} next={page.data.next} cursor={cursor} onCursor={onCursor} noun="paths" />
        </>
      )}
    </div>
  );
}

function HiddenView({
  t, cursor, onCursor, busy, run, layers,
}: { t: BrowseTarget; cursor: string | undefined; onCursor: (c: string | undefined) => void; layers: LayerEntry[] } & RunProps) {
  const page = useQuery(hiddenQuery(t, cursor));
  if (page.isPending) return <Pending reason={page.failureReason} />;
  if (page.isError) return <BrowseError error={page.error} onRetry={() => void page.refetch()} />;
  if (page.data.hidden.length === 0 && !cursor) {
    return (
      <EmptyState icon={<EyeOff />} title="Nothing hidden">
        No layer deletes, empties or replaces what a layer below it holds.
      </EmptyState>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        What the running image does not show but its layers still carry: anyone who can pull the image can read these.
      </p>
      <Truncated limit={page.data.truncated} />
      <Table>
        <THead>
          <TR>
            <TH>Path</TH>
            <TH>How</TH>
            <TH>In</TH>
            <TH>By</TH>
            <TH className="text-right">Size</TH>
            <TH className="w-px" />
          </TR>
        </THead>
        <TBody>
          {page.data.hidden.map((h) => {
            const layer = layers[h.layer];
            return (
              <TR key={`${h.path} ${h.layer}`}>
                <TD className="max-w-[26rem]">
                  <span className="block truncate font-mono text-[12.5px]">{h.path}</span>
                </TD>
                <TD>
                  <Badge tone={howTone(h.how)}>{h.how}</Badge>
                </TD>
                <TD className="text-xs text-muted-foreground">
                  <LayerRef layers={layers} index={h.layer} />
                </TD>
                <TD className="text-xs text-muted-foreground">
                  <LayerRef layers={layers} index={h.hiddenBy} />
                </TD>
                <TD className="text-right tabular whitespace-nowrap">{h.type === "file" ? formatBytes(h.size) : ""}</TD>
                <TD>
                  {layer && h.type === "file" ? (
                    <DownloadButton
                      label={`Download ${h.path} from layer ${h.layer}`}
                      busy={busy === `hidden ${h.layer} ${h.entry}`}
                      onClick={() => run(`hidden ${h.layer} ${h.entry}`, h.path, () => downloadEntry(t, layer.digest, h.entry, baseName(h.path)))}
                    />
                  ) : null}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
      <CursorPagination shown={page.data.hidden.length} next={page.data.next} cursor={cursor} onCursor={onCursor} noun="paths" />
    </div>
  );
}
