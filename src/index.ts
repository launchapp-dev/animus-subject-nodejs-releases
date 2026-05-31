import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-nodejs-releases";
const VERSION = "0.1.0";
const SUBJECT_KIND = "nodejs.release";
const DEFAULT_INDEX_URL = "https://nodejs.org/download/release/index.json";
const DEFAULT_RELEASE_BASE_URL = "https://nodejs.org/download/release";

interface Config {
  indexUrl: string;
  releaseBaseUrl: string;
  major?: number;
  lts?: boolean;
  security?: boolean;
  file?: string;
  localQuery?: string;
  limit: number;
}

interface NodejsRelease {
  version: string;
  date?: string;
  files?: string[];
  npm?: string;
  v8?: string;
  uv?: string;
  zlib?: string;
  openssl?: string;
  modules?: string;
  lts?: string | false;
  security?: boolean;
}

interface ListResult {
  releases: NodejsRelease[];
  next_cursor: string | null;
  fetchedAt: string;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readOptionalBool(raw: string | undefined): boolean | undefined {
  if (!raw) return undefined;
  const value = raw.trim().toLowerCase();
  if (["1", "true", "yes", "y"].includes(value)) return true;
  if (["0", "false", "no", "n"].includes(value)) return false;
  return undefined;
}

function readOptionalMajor(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const value = Number.parseInt(raw.replace(/^v/i, ""), 10);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

function readConfig(): Config {
  return {
    indexUrl: optionalEnv("NODEJS_INDEX_URL") ?? DEFAULT_INDEX_URL,
    releaseBaseUrl: normalizeBaseUrl(optionalEnv("NODEJS_RELEASE_BASE_URL"), DEFAULT_RELEASE_BASE_URL),
    major: readOptionalMajor(optionalEnv("NODEJS_MAJOR")),
    lts: readOptionalBool(optionalEnv("NODEJS_LTS")),
    security: readOptionalBool(optionalEnv("NODEJS_SECURITY")),
    file: optionalEnv("NODEJS_FILE"),
    localQuery: optionalEnv("NODEJS_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("NODEJS_LIMIT"), 100, 500),
  };
}

function encodeSegment(value: string | number): string {
  return encodeURIComponent(String(value));
}

function decodeSegment(value: string): string {
  return decodeURIComponent(value);
}

function normalizeLabelValue(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9@._/-]+/g, "-").replace(/^-+|-+$/g, "") || "unknown";
}

function normalizeVersion(raw: string): string {
  return raw.startsWith("v") ? raw : `v${raw}`;
}

function parseVersion(version: string): { major: number; minor: number; patch: number } {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) return { major: 0, minor: 0, patch: 0 };
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

function releaseSubjectId(release: NodejsRelease): string {
  return `${SUBJECT_KIND}:${encodeSegment(release.version)}`;
}

function parseReleaseSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  if (!raw) throw new Error(`expected id '${SUBJECT_KIND}:<version>' or '<version>', got '${id}'`);
  return normalizeVersion(decodeSegment(raw));
}

function isLts(release: NodejsRelease): boolean {
  return typeof release.lts === "string" && release.lts.length > 0;
}

function ltsCodename(release: NodejsRelease): string | undefined {
  return isLts(release) ? String(release.lts) : undefined;
}

function nativeStatus(release: NodejsRelease): string {
  if (release.security) return "security";
  const lts = ltsCodename(release);
  if (lts) return `lts:${lts}`;
  return "current";
}

function statusFromRelease(release: NodejsRelease): SubjectStatus {
  if (release.security) return "blocked";
  if (isLts(release)) return "done";
  return "ready";
}

function priorityFromRelease(release: NodejsRelease): number {
  if (release.security) return 1;
  if (isLts(release)) return 1;
  const version = parseVersion(release.version);
  if (version.major >= 20 && version.patch === 0) return 2;
  if ((release.files ?? []).some((file) => file === "linux-x64" || file === "osx-arm64-tar" || file === "win-x64-msi")) return 3;
  return 4;
}

function releaseDateIso(release: NodejsRelease, fallback = new Date().toISOString()): string {
  if (!release.date) return fallback;
  const millis = Date.parse(`${release.date}T00:00:00.000Z`);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : fallback;
}

function releaseUrl(config: Config, version: string): string {
  return `${config.releaseBaseUrl}/${encodeSegment(version)}/`;
}

function labelsFromRelease(config: Config, release: NodejsRelease): string[] {
  const version = parseVersion(release.version);
  const labels = new Set<string>([
    "nodejs",
    "release",
    `major:${version.major}`,
    `native:${normalizeLabelValue(nativeStatus(release))}`,
  ]);
  if (isLts(release)) labels.add("lts");
  if (ltsCodename(release)) labels.add(`lts:${normalizeLabelValue(ltsCodename(release)!)}`);
  if (release.security) labels.add("security");
  for (const file of release.files ?? []) labels.add(`file:${normalizeLabelValue(file)}`);
  if (release.npm) labels.add(`npm:${normalizeLabelValue(release.npm)}`);
  if (release.v8) labels.add(`v8:${normalizeLabelValue(release.v8.split(".").slice(0, 2).join("."))}`);
  if (config.file) labels.add(`filter-file:${normalizeLabelValue(config.file)}`);
  return [...labels];
}

function descriptionFromRelease(release: NodejsRelease): string {
  return [
    release.date ? `date:${release.date}` : undefined,
    isLts(release) ? `lts:${release.lts}` : "current",
    release.security ? "security:true" : undefined,
    release.npm ? `npm:${release.npm}` : undefined,
    release.v8 ? `v8:${release.v8}` : undefined,
    release.openssl ? `openssl:${release.openssl}` : undefined,
  ].filter(Boolean).join(" | ");
}

function subjectFromRelease(config: Config, release: NodejsRelease, fetchedAt = new Date().toISOString()): Subject {
  const version = parseVersion(release.version);
  const releaseDate = releaseDateIso(release, fetchedAt);
  return {
    id: releaseSubjectId(release),
    kind: SUBJECT_KIND,
    title: `Node.js ${release.version}`,
    description: descriptionFromRelease(release),
    status: statusFromRelease(release),
    created_at: releaseDate,
    updated_at: releaseDate,
    labels: labelsFromRelease(config, release),
    assignee: ltsCodename(release) ?? `major-${version.major}`,
    url: releaseUrl(config, release.version),
    native_status: nativeStatus(release),
    priority: priorityFromRelease(release),
    custom: {
      version: release.version,
      major: version.major,
      minor: version.minor,
      patch: version.patch,
      date: release.date,
      files: release.files,
      npm: release.npm,
      v8: release.v8,
      uv: release.uv,
      zlib: release.zlib,
      openssl: release.openssl,
      modules: release.modules,
      lts: release.lts,
      lts_codename: ltsCodename(release),
      security: release.security,
      raw: release,
    },
  };
}

function matchesFilters(config: Config, release: NodejsRelease, params: SubjectListParams, fetchedAt = new Date().toISOString()): boolean {
  const subject = subjectFromRelease(config, release, fetchedAt);
  const version = parseVersion(release.version);
  if (config.major !== undefined && version.major !== config.major) return false;
  if (config.lts !== undefined && isLts(release) !== config.lts) return false;
  if (config.security !== undefined && Boolean(release.security) !== config.security) return false;
  if (config.file && !(release.files ?? []).includes(config.file)) return false;
  if (config.localQuery) {
    const needle = config.localQuery.toLowerCase();
    const haystack = [
      release.version,
      release.date,
      release.npm,
      release.v8,
      release.uv,
      release.zlib,
      release.openssl,
      release.modules,
      ltsCodename(release),
      ...(release.files ?? []),
      subject.title,
      subject.description,
      ...(subject.labels ?? []),
    ].filter(Boolean).join(" ").toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function pageReleases(config: Config, releases: NodejsRelease[], params: SubjectListParams, fetchedAt = new Date().toISOString()): ListResult {
  const filtered = releases.filter((release) => matchesFilters(config, release, params, fetchedAt));
  const offset = Math.max(0, Number.parseInt(params.cursor ?? "0", 10) || 0);
  const limit = Math.max(1, Math.min(params.limit ?? config.limit, config.limit));
  const page = filtered.slice(offset, offset + limit);
  const nextOffset = offset + limit;
  return { releases: page, next_cursor: nextOffset < filtered.length ? String(nextOffset) : null, fetchedAt };
}

class NodejsReleasesClient {
  constructor(private readonly config: Config) {}

  async releases(): Promise<NodejsRelease[]> {
    const headers = new Headers();
    headers.set("Accept", "application/json");
    headers.set("User-Agent", `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`);
    const response = await fetch(this.config.indexUrl, { headers });
    const text = await response.text();
    if (!response.ok) throw new Error(`Node.js release index ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return text ? JSON.parse(text) as NodejsRelease[] : [];
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: NodejsReleasesClient; config: Config } | null = null;
  const runtime = (): { client: NodejsReleasesClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new NodejsReleasesClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const fetchedAt = new Date().toISOString();
      const result = pageReleases(config, await client.releases(), params, fetchedAt);
      return {
        subjects: result.releases.map((release) => subjectFromRelease(config, release, result.fetchedAt)),
        next_cursor: result.next_cursor,
        fetched_at: fetchedAt,
      };
    },
    async get(params) {
      const { client, config } = runtime();
      const version = parseReleaseSubjectId(params.id);
      const release = (await client.releases()).find((candidate) => candidate.version === version);
      if (!release) throw new Error(`Node.js release not found for id '${params.id}'`);
      return subjectFromRelease(config, release);
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: true,
        native_status_values: ["current", "security", "lts:<codename>"],
        status_dispatch_hints: [
          { native_status: "current", status: "ready" },
          { native_status: "lts:<codename>", status: "done" },
          { native_status: "security", status: "blocked" },
        ],
        custom_fields: ["version", "major", "minor", "patch", "date", "files", "npm", "v8", "uv", "zlib", "openssl", "modules", "lts", "lts_codename", "security", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        const releases = await client.releases();
        if (releases.length === 0) throw new Error("empty Node.js release index");
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  NodejsReleasesClient,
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
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Node.js releases subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "NODEJS_MAJOR", description: "Optional Node.js major version filter, such as 24.", required: false },
    { name: "NODEJS_LTS", description: "Optional LTS release filter. Accepts true or false.", required: false },
    { name: "NODEJS_SECURITY", description: "Optional security release filter. Accepts true or false.", required: false },
    { name: "NODEJS_FILE", description: "Optional release file/platform filter, such as linux-x64, osx-arm64-tar, or win-x64-msi.", required: false },
    { name: "NODEJS_LOCAL_QUERY", description: "Optional local text query applied to release records.", required: false },
    { name: "NODEJS_LIMIT", description: "Optional maximum release count from 1 to 500. Defaults to 100.", required: false },
    { name: "NODEJS_INDEX_URL", description: "Optional Node.js release index JSON URL. Defaults to https://nodejs.org/download/release/index.json.", required: false },
    { name: "NODEJS_RELEASE_BASE_URL", description: "Optional Node.js release base URL. Defaults to https://nodejs.org/download/release.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
