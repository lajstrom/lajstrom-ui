import { describe, expect, it } from "vitest";

import { archiveName, baseName, howTone, layerFileName, layerName, modeString } from "./contents-model";

describe("contents model", () => {
  it("shows a mode as ls -l does", () => {
    expect(modeString(0o644, "file")).toBe("-rw-r--r--");
    expect(modeString(0o755, "dir")).toBe("drwxr-xr-x");
    expect(modeString(0o777, "symlink")).toBe("lrwxrwxrwx");
    expect(modeString(0o4755, "file")).toBe("-rwsr-xr-x");
    expect(modeString(0o2644, "file")).toBe("-rw-r-Sr--");
    expect(modeString(0o1777, "dir")).toBe("drwxrwxrwt");
  });
  it("names a download by the last component of a path", () => {
    expect(baseName("app/.env")).toBe(".env");
    expect(baseName("etc/")).toBe("etc");
    expect(baseName("../escape")).toBe("escape");
    expect(baseName("..")).toBe("file");
  });
  it("colours a hidden path by how it is hidden", () => {
    expect(howTone("whiteout")).toBe("danger");
    expect(howTone("opaque")).toBe("warning");
    expect(howTone("replaced")).toBe("neutral");
  });
  it("names layers and their downloads", () => {
    const d = "sha256:9f2c0123456789abcdef";
    expect(layerName({ title: "", digest: d })).toBe("9f2c01234567");
    expect(layerName({ title: "app.tar.gz", digest: d })).toBe("app.tar.gz");
    expect(layerFileName({ title: "", digest: d, mediaType: "application/vnd.oci.image.layer.v1.tar+gzip" }, false)).toBe("9f2c01234567.tar.gz");
    expect(layerFileName({ title: "", digest: d, mediaType: "application/vnd.oci.image.layer.v1.tar+gzip" }, true)).toBe("9f2c01234567.tar");
    expect(layerFileName({ title: "requests-2.0.tar.gz", digest: d, mediaType: "x" }, true)).toBe("requests-2.0.tar");
    expect(layerFileName({ title: "a.tgz", digest: d, mediaType: "x" }, true)).toBe("a.tar");
    expect(archiveName("acme/web", "sha256:ab")).toBe("acme_web-sha256_ab.oci.tar");
  });
});
