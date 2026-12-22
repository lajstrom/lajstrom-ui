import { describe, expect, it } from "vitest";

import { BIG_READ_MS, browse, entryBytes, hiddenPage, kindOf, merge, stillReading, treePage } from "./browse";

const noManifests = () => null;

function web(ref = "1.4.0", platform: string | null = null) {
  const b = browse("oci", "internal", "acme/web", ref, null, platform, noManifests);
  if (!("layers" in b)) throw new Error("not an image manifest");
  return b.layers;
}

describe("mock browsing", () => {
  it("merges the image's layers as archive.Merge of the server does", () => {
    const { tree, hidden } = merge(web());
    expect(tree.map((e) => `${e.name}@${e.layer}`)).toEqual([
      "app@1", "app/main@1", "bin@0", "bin/ash@0", "bin/busybox@0", "bin/sh@0", "etc@0", "etc/app.conf@2", "etc/os-release@0", "tmp@1",
    ]);
    expect(hidden.map((h) => `${h.path}@${h.layer}<-${h.hiddenBy}:${h.how}`)).toEqual([
      "app/.env@1<-2:whiteout", "etc/app.conf@1<-2:replaced", "tmp/build.log@1<-2:opaque",
    ]);
  });
  it("serves files by index or path, a hardlink's target, and refuses links", () => {
    const layers = web();
    expect(entryBytes(layers, layers[1]!.digest, null, "app/.env")).toContain("STRIPE_KEY");
    expect(entryBytes(layers, layers[0]!.digest, 5, null)).toBe("\u007fELF busybox"); // bin/ash, a hardlink
    expect(entryBytes(layers, layers[0]!.digest, 4, null)).toMatchObject({ error: 409 });
    expect(entryBytes(layers, layers[0]!.digest, 99, null)).toMatchObject({ error: 404 });
  });
  it("pages the tree by name and the hidden list", () => {
    const layers = web();
    const p1 = treePage(layers, null, null, 4);
    const p2 = treePage(layers, null, p1.next ?? null, 4);
    expect(p1.entries).toHaveLength(4);
    expect(p2.entries[0]!.name).toBe("bin/busybox");
    expect(treePage(layers, "etc/", null, 100).entries.map((e) => e.name)).toEqual(["etc/app.conf", "etc/os-release"]);
    expect(hiddenPage(layers, null, 2).next).toBeDefined();
  });
  it("answers an index without a platform with its manifests, and one platform's manifest", () => {
    expect(browse("oci", "internal", "acme/web", "multi", null, null, noManifests)).toHaveProperty("index");
    expect(browse("oci", "internal", "acme/web", "multi", null, "linux/arm64", noManifests)).toHaveProperty("layers");
    expect(browse("oci", "internal", "acme/web", "multi", null, "windows/amd64", noManifests)).toMatchObject({ error: 404 });
    expect(browse("oci", "internal", "acme/other", "1.4.0", null, null, noManifests)).toMatchObject({ error: 404 });
  });
  it("reads a layer's kind as the server does: the media type, then the title", () => {
    expect(kindOf("application/vnd.lajstrom.pypi.wheel.v1+zip", "x-1.0-py3-none-any.whl")).toBe("zip");
    expect(kindOf("application/vnd.lajstrom.maven.artifact.v1", "app-1.0.jar")).toBe("zip");
    expect(kindOf("application/vnd.lajstrom.maven.artifact.v1", "app-1.0.pom")).toBeNull();
    expect(kindOf("application/vnd.lajstrom.npm.tarball.v1.tar+gzip", "x-1.0.tgz")).toBe("tar+gzip");
    expect(kindOf("application/vnd.lajstrom.raw.file.v1", "dist/x.TAR.ZST")).toBe("tar+zstd");
    expect(kindOf("application/vnd.oci.image.layer.v1.tar+gzip+encrypted")).toBe("tar+gzip");
    expect(kindOf("application/vnd.lajstrom.deb.package.v1", "x.deb")).toBeNull();
  });
  it("lists a wheel's files", () => {
    const manifests = () => ({
      manifests: [
        {
          variant: "py3-none-any",
          digest: "sha256:m",
          mediaType: "application/vnd.oci.image.manifest.v1+json",
          size: 1,
          manifest: { layers: [{ digest: "sha256:w", mediaType: "application/vnd.lajstrom.pypi.wheel.v1+zip", annotations: { "org.opencontainers.image.title": "requests-2.0-py3-none-any.whl" } }] },
        },
      ],
    });
    const b = browse("pypi", "internal", "requests", "2.0", null, null, manifests as never);
    if (!("layers" in b)) throw new Error("no layers");
    expect(b.list.layers?.[0]?.archive).toBe("zip");
    expect(b.layers[0]!.entries.map((e) => e.path)).toEqual(["requests/__init__.py", "requests-2.0.dist-info/METADATA", "requests-2.0.dist-info/RECORD"]);
    expect(entryBytes(b.layers, "sha256:w", null, "requests-2.0.dist-info/METADATA")).toContain("Version: 2.0");
  });
});

describe("mock browsing of a large layer", () => {
  it("reads a table of contents in the background for a while, from its first request", () => {
    expect(stillReading("k", 1000)).toBe(4);
    expect(stillReading("k", 3500)).toBe(2);
    expect(stillReading("k", 1000 + BIG_READ_MS)).toBeNull();
    expect(stillReading("other", 1000 + BIG_READ_MS)).toBe(4);
    const b = browse("oci", "internal", "acme/web", "big", null, null, () => null);
    expect("big" in b && b.big).toBe(true);
  });
});
