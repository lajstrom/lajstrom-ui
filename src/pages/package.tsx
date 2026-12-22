import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { AlertTriangle, FileCheck2, Info, Package as PackageIcon, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { infoQuery, packageQuery, repoQuery, versionQuery, versionsQuery } from "@/api/queries";
import { requirementText } from "@/api/requirements";
import type { Repo } from "@/api/types";
import { ErrorState, FormatMark, PageHeader, Principal, RelativeTime, SignedBadge } from "@/components/common";
import { PointerBadges } from "@/components/pointers";
import { SnippetTabs } from "@/components/snippets";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CopyText } from "@/components/ui/code-block";
import { Properties, Property, Skeleton } from "@/components/ui/misc";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { formatBytes, formatNumber, pluralize, shortDigest } from "@/lib/format";
import { formatSpec, snippetContext, type FormatSpec } from "@/lib/formats";
import { variantShort } from "@/lib/variants";

import { MetadataRows } from "./metadata";
import { useWithheld, type Withheld } from "./requirements";
import { derivePackage, groupVersions, latestByPointer, packageCrumbs, type PackageInfo, type VersionGroup } from "./package-model";
import { ImagePage, OpenImageCard } from "./image";
import { VersionPage } from "./version";
import { deletes } from "./version-changes";
import { DeleteVersionsDialog } from "./version-dialogs";

/** /$format/$repo/<package name>[/-/<version>]: the splat keeps raw paths and maven coordinates whole. */
export function PackageRoute() {
  const { format = "", repo = "", _splat = "" } = useParams({ strict: false }) as Record<string, string | undefined>;
  const i = _splat.indexOf("/-/");
  const name = i === -1 ? _splat : _splat.slice(0, i);
  const version = i === -1 ? null : _splat.slice(i + 3);
  if (format === "oci") {
    // An oci repo indexes no packages: an image is its repository path and a tag or a digest.
    return version ? (
      <ImagePage format={format} repoName={repo} name={name} version={version} />
    ) : (
      <OpenImageCard repo={{ format, name: repo }} path={name} />
    );
  }
  return version ? (
    <VersionPage format={format} repoName={repo} name={name} version={version} />
  ) : (
    <PackagePage format={format} repoName={repo} name={name} />
  );
}

function PackagePage({ format, repoName, name }: { format: string; repoName: string; name: string }) {
  const spec = formatSpec(format);
  const repo = useQuery(repoQuery(format, repoName));
  const pkg = useQuery(packageQuery(format, repoName, name));
  const versions = useQuery(versionsQuery(format, repoName, name));
  const groups = useMemo(() => groupVersions(versions.data ?? []), [versions.data]);
  const isRaw = format === "raw";
  // A server without GET …/packages/{name}: the package is what its versions say, and the
  // newest version in detail adds its metadata.
  const derived = pkg.data === null;
  // The latest version: the one npm's dist-tag latest names, else the newest.
  const newest = versions.data ? (latestByPointer(versions.data) ?? versions.data[0]?.version) : undefined;
  const latest = useQuery({ ...versionQuery(format, repoName, name, newest ?? ""), enabled: derived && newest !== undefined });
  const p: PackageInfo | undefined =
    pkg.data ?? (derived && versions.data ? derivePackage(format, repoName, name, versions.data, latest.data, spec) : undefined);
  const failed = pkg.isError ? pkg.error : derived && versions.isError ? versions.error : null;
  // The versions ticked for a batch delete; a version gone from the list is not one any more.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const selected = groups.filter((g) => ticked.has(g.version));
  const selectable = repo.data !== undefined && deletes(repo.data);
  // The required attachments of the repo, and the versions each leaves out; ?unmet=<n> shows
  // those of the n-th (policy.md §11).
  const withheld = useWithheld(repo.data, name);
  const search = useSearch({ strict: false }) as { unmet?: string };
  const navigate = useNavigate();
  const lacking = withheld[Number(search.unmet) - 1];
  const shown = lacking?.versions ? groups.filter((g) => lacking.versions!.has(g.version)) : groups;
  const showLacking = (n: number | undefined) => void navigate({ to: ".", search: (p: { unmet?: string }) => ({ ...p, unmet: n ? String(n) : undefined }), replace: true });

  if (failed) {
    return (
      <>
        <PageHeader crumbs={packageCrumbs(format, repoName, name)} title={name} />
        <Card>
          <ErrorState error={failed} onRetry={() => void (pkg.isError ? pkg.refetch() : versions.refetch())} />
        </Card>
      </>
    );
  }

  const nonstandard = versions.data?.some((v) => v.variants.some((x) => x.attrs?.["lajstrom.pypi.nonstandard"] === "true"));
  return (
    <>
      <PageHeader
        crumbs={packageCrumbs(format, repoName, name)}
        icon={<FormatMark format={format} className="h-6 min-w-10 text-[11px]" />}
        title={<span className={cn(format === "maven" && "font-mono text-lg")}>{isRaw ? name.split("/").at(-1) : name}</span>}
        badges={
          p?.latestVersion ? (
            <Tooltip content={isRaw ? "Current version: the path resolves to it" : "Latest version"}>
              <Badge tone="primary" className="font-mono">
                {isRaw ? shortDigest(p.latestVersion, 8) : p.latestVersion}
              </Badge>
            </Tooltip>
          ) : null
        }
        description={p ? p.summary : <Skeleton className="h-4 w-80" />}
      />

      {nonstandard ? (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            Some versions are not valid PEP 440 versions. Lajstrom accepted them and flagged them{" "}
            <code className="font-mono">lajstrom.pypi.nonstandard=true</code>; pip may sort them unexpectedly.
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="min-w-0 self-start">
          <CardHeader
            title="Versions"
            actions={
              selectable && selected.length ? (
                <Button size="sm" onClick={() => setDeleting(true)}>
                  <Trash2 />
                  Delete {pluralize(selected.length, "version")}
                </Button>
              ) : null
            }
            description={
              lacking ? (
                <>
                  {pluralize(shown.length, "version")} of {groups.length} lacking {requirementText(lacking.requirement)}, withheld while the repo requires it ·{" "}
                  <button type="button" className="cursor-pointer text-primary hover:underline" onClick={() => showLacking(undefined)}>
                    every version
                  </button>
                </>
              ) : versions.data ? (
                `${pluralize(groups.length, "version")}${spec.variantLabel ? `, ${pluralize(groups.reduce((n, g) => n + g.variants.length, 0), "manifest")} (one per ${spec.variantLabel.toLowerCase()})` : ""} · tags are immutable`
              ) : null
            }
          />
          {versions.isError ? (
            <ErrorState error={versions.error} />
          ) : !versions.data ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : (
            <VersionsTable
              format={format}
              repo={repoName}
              name={name}
              spec={spec}
              groups={shown}
              withheld={withheld}
              ticked={selectable ? ticked : undefined}
              onTick={(versions, on) =>
                setTicked((prev) => {
                  const next = new Set(prev);
                  for (const v of versions) {
                    if (on) next.add(v);
                    else next.delete(v);
                  }
                  return next;
                })
              }
            />
          )}
        </Card>

        {deleting && repo.data ? (
          <DeleteVersionsDialog
            repo={repo.data}
            name={name}
            groups={selected}
            total={groups.length}
            onClose={() => setDeleting(false)}
            onDeleted={() => setTicked(new Set())}
          />
        ) : null}

        <aside className="min-w-0 space-y-4">
          {withheld.length ? <RequiredCard withheld={withheld} total={groups.length} shown={Number(search.unmet) || undefined} onShow={showLacking} /> : null}
          {repo.data && p ? <InstallCard repo={repo.data} pkg={p} spec={spec} /> : <Skeleton className="h-40" />}
          {p ? <AboutCard pkg={p} spec={spec} format={format} /> : null}
          {p ? <PackageFacts pkg={p} format={format} repoName={repoName} spec={spec} /> : null}
        </aside>
      </div>
    </>
  );
}

function VersionsTable({
  format,
  repo,
  name,
  spec,
  groups,
  withheld,
  ticked,
  onTick,
}: {
  format: string;
  repo: string;
  name: string;
  spec: FormatSpec;
  groups: VersionGroup[];
  /** What the repo's required attachments leave out, for a version's badge. */
  withheld: Withheld[];
  /** The versions ticked for a batch delete; no boxes without it. */
  ticked?: ReadonlySet<string>;
  onTick: (versions: string[], on: boolean) => void;
}) {
  const navigate = useNavigate();
  const isRaw = format === "raw";
  const byKnown = groups.some((g) => g.uploadedBy !== null);
  // npm's dist-tag latest says which version is the latest; without one, the newest is.
  const tagged = latestByPointer(groups) !== undefined;
  const open = (g: VersionGroup, variant?: string) =>
    void navigate({
      to: "/$format/$repo/$",
      params: { format, repo, _splat: `${name}/-/${g.version}` },
      search: variant ? { variant } : {},
    });
  return (
    <Table>
      <THead>
        <TR>
          {ticked ? (
            <TH className="w-0 pr-0">
              <input
                type="checkbox"
                aria-label="Select every version"
                className="size-4 cursor-pointer align-middle accent-primary"
                checked={groups.length > 0 && groups.every((g) => ticked.has(g.version))}
                onChange={(e) => onTick(groups.map((g) => g.version), e.target.checked)}
              />
            </TH>
          ) : null}
          <TH>Version</TH>
          {spec.variantLabel ? <TH>{spec.variantLabel}</TH> : null}
          {format === "apt" ? <TH>Suite</TH> : null}
          <TH className="text-right">Size</TH>
          <TH>Published</TH>
          {byKnown ? <TH>By</TH> : null}
        </TR>
      </THead>
      <TBody>
        {groups.map((g, i) => (
          <TR
            key={g.version}
            className="cursor-pointer transition-colors hover:bg-surface"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a,button,input")) return;
              open(g);
            }}
          >
            {ticked ? (
              <TD className="w-0 pr-0">
                <input
                  type="checkbox"
                  aria-label={`Select ${g.version}`}
                  className="size-4 cursor-pointer align-middle accent-primary"
                  checked={ticked.has(g.version)}
                  onChange={(e) => onTick([g.version], e.target.checked)}
                />
              </TD>
            ) : null}
            <TD>
              <div className="flex items-center gap-2">
                <Link
                  to="/$format/$repo/$"
                  params={{ format, repo, _splat: `${name}/-/${g.version}` }}
                  className="font-mono text-[13px] font-medium hover:underline"
                >
                  {isRaw ? shortDigest(g.version, 16) : g.version}
                </Link>
                {i === 0 && !tagged ? <Badge tone="primary">{isRaw ? "current" : "latest"}</Badge> : null}
                <PointerBadges pointers={g.pointers} />
                <WithheldBadge withheld={withheld} version={g.version} />
                {g.yanked ? (
                  <Tooltip content={g.yanked.reason ? `Yanked: ${g.yanked.reason}` : "Yanked: installers skip it unless pinned (PEP 592)"}>
                    <Badge tone="warning">yanked</Badge>
                  </Tooltip>
                ) : null}
                <SignedBadge count={g.signatures} compact />
                {g.degraded ? (
                  <Tooltip content="Metadata layer missing or unreadable: indexed from annotations only">
                    <Badge tone="warning">degraded</Badge>
                  </Tooltip>
                ) : null}
              </div>
            </TD>
            {spec.variantLabel ? (
              <TD>
                <div className="flex flex-wrap gap-1">
                  {g.variants.map((m) => (
                    <Tooltip key={m.digest} content={`${m.variant} · tag ${m.tag}`}>
                      <button
                        type="button"
                        onClick={() => open(g, m.variant)}
                        className="cursor-pointer rounded border border-border px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                      >
                        {variantShort(m.variant)}
                      </button>
                    </Tooltip>
                  ))}
                </div>
              </TD>
            ) : null}
            {format === "apt" ? (
              <TD className="font-mono text-xs text-muted-foreground">
                {g.variants[0]?.attrs ? `${g.variants[0].attrs["lajstrom.deb.suite"] ?? ""}/${g.variants[0].attrs["lajstrom.deb.component"] ?? ""}` : "—"}
              </TD>
            ) : null}
            <TD className="text-right tabular whitespace-nowrap">{formatBytes(g.size)}</TD>
            <TD className="text-muted-foreground">
              <RelativeTime iso={g.publishedAt} />
            </TD>
            {byKnown ? (
              <TD className="text-muted-foreground">
                <Principal value={g.uploadedBy} />
              </TD>
            ) : null}
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

function InstallCard({ repo, pkg, spec }: { repo: Repo; pkg: PackageInfo; spec: FormatSpec }) {
  const info = useQuery(infoQuery);
  const ctx = snippetContext(info.data, repo);
  const snippets = spec.install(ctx, pkg);
  // A format the UI has no module for has no snippets (src/lib/formats/generic.ts).
  if (!snippets.length) return null;
  return (
    <Card>
      <CardHeader title={repo.format === "raw" ? "Download" : "Install"} description={repo.format === "raw" ? "Always the current version" : pkg.latestVersion ? `Latest: ${pkg.latestVersion}` : undefined} />
      <CardBody>
        <SnippetTabs snippets={snippets} />
      </CardBody>
    </Card>
  );
}

function AboutCard({ pkg, spec, format }: { pkg: PackageInfo; spec: FormatSpec; format: string }) {
  if (pkg.latestMetadata === undefined) return null;
  const rows = spec.metadataRows(pkg.latestMetadata);
  if (!rows.length) {
    return pkg.latestMetadata === null && format !== "raw" ? (
      <Card>
        <CardHeader title="About" />
        <CardBody className="flex items-start gap-2 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          The newest manifest has no readable metadata layer.
        </CardBody>
      </Card>
    ) : null;
  }
  return (
    <Card>
      <CardHeader title="About" description="From the metadata layer of the newest manifest" />
      <CardBody>
        <MetadataRows
          rows={rows.filter((r) => !["Summary", "Description", "File", "Package type", "Integrity", "Shasum"].includes(r.label))}
          compact
        />
      </CardBody>
    </Card>
  );
}

function PackageFacts({ pkg, format, repoName, spec }: { pkg: PackageInfo; format: string; repoName: string; spec: FormatSpec }) {
  const info = useQuery(infoQuery);
  const host = info.data ? new URL(info.data.externalURL).host : "";
  return (
    <Card>
      <CardHeader icon={<PackageIcon />} title={`${spec.noun.one[0]!.toUpperCase()}${spec.noun.one.slice(1)}`} />
      <CardBody>
        <Properties className="grid-cols-[6.5rem_1fr]">
          <Property label="Name">
            <span className="font-mono text-[12.5px] break-all">{pkg.name}</span>
          </Property>
          {pkg.nameOci && pkg.nameOci !== pkg.name ? (
            <Property label="OCI path">
              <Tooltip content="EscapeName of manifest-profile.md §4.1: lowercase, escaped">
                <span className="font-mono text-[12.5px] break-all">{pkg.nameOci}</span>
              </Tooltip>
            </Property>
          ) : null}
          <Property label="OCI repo">
            <CopyText value={`${host}/${pkg.ociRepository}`} display={pkg.ociRepository} label="OCI repository" />
          </Property>
          {pkg.versions !== undefined ? (
            <Property label="Versions">
              {formatNumber(pkg.versions)}
              {pkg.manifests !== undefined && pkg.manifests !== pkg.versions ? (
                <span className="text-muted-foreground"> ({pkg.manifests} manifests)</span>
              ) : null}
            </Property>
          ) : null}
          <Property label="Total size">{formatBytes(pkg.size)}</Property>
          <Property label="First published">
            <RelativeTime iso={pkg.createdAt} />
          </Property>
          {pkg.updatedAt ? (
            <Property label="Updated">
              <RelativeTime iso={pkg.updatedAt} />
            </Property>
          ) : null}
          <Property label="Repository">
            <Link to="/$format/$repo" params={{ format, repo: repoName }} className="text-primary hover:underline">
              {format}/{repoName}
            </Link>
          </Property>
        </Properties>
      </CardBody>
    </Card>
  );
}

/** A version that a required attachment leaves out: the repo does not serve it. */
function WithheldBadge({ withheld, version }: { withheld: Withheld[]; version: string }) {
  const lacks = withheld.filter((w) => w.versions?.has(version)).map((w) => requirementText(w.requirement));
  if (!lacks.length) return null;
  return (
    <Tooltip content={`Not served: it lacks ${lacks.join(", and ")}, which the repo requires. It is served once the attachment is pushed and verified.`}>
      <Badge tone="danger">withheld</Badge>
    </Tooltip>
  );
}

/** The repo's required attachments, how many versions of the package each leaves out, and the way
 * to them (?unmet=). */
function RequiredCard({ withheld, total, shown, onShow }: { withheld: Withheld[]; total: number; shown: number | undefined; onShow: (n: number | undefined) => void }) {
  return (
    <Card>
      <CardHeader icon={<FileCheck2 />} title="Required attachments" description="The repo serves a version only once it has each of these, verified." />
      <CardBody className="space-y-2.5 text-sm">
        {withheld.map((w, i) => (
          <div key={i} className="space-y-0.5">
            <p>{requirementText(w.requirement)}</p>
            <p className="text-xs text-muted-foreground">
              {w.versions === undefined ? (
                "…"
              ) : w.versions.size === 0 ? (
                `Every version of ${pluralize(total, "version")} has it.`
              ) : (
                <>
                  {pluralize(w.versions.size, "version")} of {total} {w.versions.size === 1 ? "lacks" : "lack"} it ·{" "}
                  <button type="button" className="cursor-pointer text-primary hover:underline" onClick={() => onShow(shown === i + 1 ? undefined : i + 1)}>
                    {shown === i + 1 ? "every version" : "show them"}
                  </button>
                </>
              )}
            </p>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
