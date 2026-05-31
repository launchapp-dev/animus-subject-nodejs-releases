import { describe, expect, it } from "vitest";
import {
  descriptionFromRelease,
  isLts,
  labelsFromRelease,
  ltsCodename,
  matchesFilters,
  nativeStatus,
  normalizeBaseUrl,
  normalizeVersion,
  pageReleases,
  parseReleaseSubjectId,
  parseVersion,
  priorityFromRelease,
  releaseDateIso,
  releaseSubjectId,
  releaseUrl,
  statusFromRelease,
  subjectFromRelease,
} from "./index.js";

const config = {
  indexUrl: "https://nodejs.org/download/release/index.json",
  releaseBaseUrl: "https://nodejs.org/download/release",
  limit: 100,
};

const currentRelease = {
  version: "v26.2.0",
  date: "2026-05-20",
  files: ["linux-x64", "osx-arm64-tar", "win-x64-msi"],
  npm: "11.13.0",
  v8: "14.6.202.34",
  uv: "1.52.1",
  zlib: "1.3.1",
  openssl: "3.5.6",
  modules: "147",
  lts: false as false,
  security: false,
};

const ltsRelease = {
  version: "v24.16.0",
  date: "2026-05-21",
  files: ["linux-x64", "osx-arm64-tar", "win-x64-msi"],
  npm: "11.13.0",
  v8: "13.6.233.17",
  uv: "1.51.0",
  zlib: "1.3.1",
  openssl: "3.5.6",
  modules: "137",
  lts: "Krypton",
  security: false,
};

const securityRelease = {
  version: "v25.8.2",
  date: "2026-03-24",
  files: ["linux-x64"],
  npm: "11.11.1",
  v8: "14.1.146.11",
  openssl: "3.5.5",
  modules: "141",
  lts: false as false,
  security: true,
};

describe("Node.js release subject mapping", () => {
  it("normalizes URLs, versions, and ids", () => {
    expect(normalizeBaseUrl(undefined, "https://nodejs.org/download/release")).toBe("https://nodejs.org/download/release");
    expect(normalizeBaseUrl("https://example.test/releases/", "x")).toBe("https://example.test/releases");
    expect(normalizeVersion("26.2.0")).toBe("v26.2.0");
    expect(normalizeVersion("v26.2.0")).toBe("v26.2.0");
    expect(parseVersion("v26.2.0")).toEqual({ major: 26, minor: 2, patch: 0 });
    expect(releaseSubjectId(currentRelease)).toBe("nodejs.release:v26.2.0");
    expect(parseReleaseSubjectId("nodejs.release:v26.2.0")).toBe("v26.2.0");
    expect(parseReleaseSubjectId("24.16.0")).toBe("v24.16.0");
    expect(() => parseReleaseSubjectId("nodejs.release:")).toThrow(/expected id/);
  });

  it("maps status and priority", () => {
    expect(isLts(ltsRelease)).toBe(true);
    expect(isLts(currentRelease)).toBe(false);
    expect(ltsCodename(ltsRelease)).toBe("Krypton");
    expect(nativeStatus(ltsRelease)).toBe("lts:Krypton");
    expect(nativeStatus(currentRelease)).toBe("current");
    expect(nativeStatus(securityRelease)).toBe("security");
    expect(statusFromRelease(ltsRelease)).toBe("done");
    expect(statusFromRelease(currentRelease)).toBe("ready");
    expect(statusFromRelease(securityRelease)).toBe("blocked");
    expect(priorityFromRelease(securityRelease)).toBe(1);
    expect(priorityFromRelease(ltsRelease)).toBe(1);
    expect(priorityFromRelease(currentRelease)).toBe(2);
  });

  it("builds labels, descriptions, and dates", () => {
    expect(releaseDateIso(currentRelease)).toBe("2026-05-20T00:00:00.000Z");
    expect(releaseUrl(config, currentRelease.version)).toBe("https://nodejs.org/download/release/v26.2.0/");
    expect(descriptionFromRelease(ltsRelease)).toContain("lts:Krypton");
    expect(labelsFromRelease({ ...config, file: "linux-x64" }, ltsRelease)).toEqual([
      "nodejs",
      "release",
      "major:24",
      "native:lts-krypton",
      "lts",
      "lts:krypton",
      "file:linux-x64",
      "file:osx-arm64-tar",
      "file:win-x64-msi",
      "npm:11.13.0",
      "v8:13.6",
      "filter-file:linux-x64",
    ]);
  });

  it("filters and pages releases", () => {
    const releases = [currentRelease, ltsRelease, securityRelease];
    const fetchedAt = "2026-05-31T00:00:00.000Z";
    expect(matchesFilters({ ...config, major: 24, lts: true, file: "linux-x64" }, ltsRelease, { status: ["done"], assignee: ["Krypton"] }, fetchedAt)).toBe(true);
    expect(matchesFilters({ ...config, major: 24 }, currentRelease, {}, fetchedAt)).toBe(false);
    expect(matchesFilters({ ...config, security: true }, securityRelease, { labels_all: ["security"] }, fetchedAt)).toBe(true);
    expect(matchesFilters({ ...config, localQuery: "openssl:3.5.6" }, ltsRelease, {}, fetchedAt)).toBe(true);
    expect(matchesFilters(config, ltsRelease, { updated_since: "2026-06-01T00:00:00.000Z" }, fetchedAt)).toBe(false);
    expect(pageReleases({ ...config, limit: 1 }, releases, {}, fetchedAt)).toMatchObject({ next_cursor: "1", releases: [currentRelease] });
    expect(pageReleases({ ...config, limit: 1 }, releases, { cursor: "1" }, fetchedAt)).toMatchObject({ next_cursor: "2", releases: [ltsRelease] });
  });

  it("emits required Animus subject fields", () => {
    expect(subjectFromRelease(config, ltsRelease, "2026-05-31T00:00:00.000Z")).toMatchObject({
      id: "nodejs.release:v24.16.0",
      kind: "nodejs.release",
      title: "Node.js v24.16.0",
      native_status: "lts:Krypton",
      status: "done",
      priority: 1,
      assignee: "Krypton",
      url: "https://nodejs.org/download/release/v24.16.0/",
      created_at: "2026-05-21T00:00:00.000Z",
      updated_at: "2026-05-21T00:00:00.000Z",
      custom: {
        version: "v24.16.0",
        major: 24,
        minor: 16,
        patch: 0,
        npm: "11.13.0",
        v8: "13.6.233.17",
        openssl: "3.5.6",
        modules: "137",
        lts: "Krypton",
        lts_codename: "Krypton",
        security: false,
      },
    });
  });
});
