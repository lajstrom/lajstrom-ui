// An image of an oci repo (#1446): the oci repos index no packages, so an image is reached by its
// repository path and a tag or a digest, /oci/<repo>/<path>/-/<tag>, and its page is what it
// holds: its layers, the files as the image shows them, and what its layers hide.

import { useNavigate } from "@tanstack/react-router";
import { Container, FolderTree } from "lucide-react";
import { useState } from "react";

import type { Repo } from "@/api/types";
import { FormatMark, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import { ContentsCard } from "./contents";

export function ImagePage({ format, repoName, name, version }: { format: string; repoName: string; name: string; version: string }) {
  const digestRef = version.startsWith("sha256:");
  return (
    <>
      <PageHeader
        crumbs={[
          { label: "Repositories", to: "/" },
          { label: format, to: "/", search: { format } },
          { label: repoName, to: "/$format/$repo", params: { format, repo: repoName } },
          { label: name },
        ]}
        icon={<FormatMark format={format} className="h-6 min-w-10 text-[11px]" />}
        title={`${name}${digestRef ? "@" : ":"}${version}`}
        description="The image's layers and every file in them; the files as the image shows them; and what later layers hide but still carry."
      />
      <ContentsCard target={{ format, repo: repoName, name, version }} image />
    </>
  );
}

/** On an oci repo's page: open an image by its repository path and a tag or a digest. */
export function OpenImageCard({ repo, path: initialPath = "" }: { repo: Pick<Repo, "format" | "name">; path?: string }) {
  const navigate = useNavigate();
  const [path, setPath] = useState(initialPath);
  const [ref, setRef] = useState("latest");
  const clean = path.trim().replace(/^\/+|\/+$/g, "");
  const open = () =>
    void navigate({ to: "/$format/$repo/$", params: { format: repo.format, repo: repo.name, _splat: `${clean}/-/${ref.trim()}` } });
  return (
    <Card className="mb-4">
      <CardHeader icon={<Container />} title="Browse an image" description="Its layers, its files as the image shows them, and what its layers hide." />
      <CardBody>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (clean && ref.trim()) open();
          }}
        >
          <label className="grid gap-1 text-xs text-muted-foreground">
            Repository path
            <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="acme/web" className="w-64 font-mono" />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Tag or digest
            <Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="latest" className="w-56 font-mono" />
          </label>
          <Button type="submit" disabled={!clean || !ref.trim()}>
            <FolderTree /> Browse
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
