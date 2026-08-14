import type {
  PiPackageCatalogItem,
  PiPackageDetail,
  PiPackageResourceType,
  PiPackageSearchRequest,
  PiPackageSearchResponse,
} from "@pi-desktop/contracts";

const NPM_SEARCH_ENDPOINT = "https://registry.npmjs.org/-/v1/search";
const NPM_REGISTRY_ENDPOINT = "https://registry.npmjs.org";
const NPM_DOWNLOADS_ENDPOINT = "https://api.npmjs.org/downloads/point";
const PI_PREVIEW_ENDPOINT = "https://pi.dev/api/packages/preview-media";
const PAGE_SIZE = 20;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const requireRecord = (value: unknown, field: string) => {
  if (!isRecord(value)) throw new Error(`Package catalog returned an invalid ${field}.`);
  return value;
};

const requireString = (value: unknown, field: string) => {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Package catalog returned an invalid ${field}.`);
  }
  return value;
};

const optionalString = (value: unknown, field: string) => {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new Error(`Package catalog returned an invalid ${field}.`);
  }
  return value || undefined;
};

const requireCount = (value: unknown, field: string) => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`Package catalog returned an invalid ${field}.`);
  }
  return value;
};

const optionalCount = (value: unknown, field: string) =>
  value === undefined ? undefined : requireCount(value, field);

const recordSize = (value: unknown, field: string) =>
  value === undefined ? 0 : Object.keys(requireRecord(value, field)).length;

const fetchJson = async (url: URL, label: string) => {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`${label} failed with status ${response.status}.`);
  return response.json() as Promise<unknown>;
};

const resourceTypesFromKeywords = (
  keywords: readonly string[],
): PiPackageResourceType[] => {
  const types: PiPackageResourceType[] = [];
  const normalized = new Set(keywords.map((keyword) => keyword.toLowerCase()));
  if (["extension", "extensions", "pi-extension"].some((key) => normalized.has(key))) types.push("extension");
  if (["skill", "skills", "pi-skill"].some((key) => normalized.has(key))) types.push("skill");
  if (["prompt", "prompts", "prompt-template"].some((key) => normalized.has(key))) types.push("prompt");
  if (["theme", "themes", "pi-theme"].some((key) => normalized.has(key))) types.push("theme");
  return types;
};

const resourceTypesFromManifest = (
  value: unknown,
  fallback: readonly PiPackageResourceType[],
) => {
  if (value === undefined) return [...fallback];
  const manifest = requireRecord(value, "Pi manifest");
  const fields = [
    ["extensions", "extension"],
    ["prompts", "prompt"],
    ["skills", "skill"],
    ["themes", "theme"],
  ] as const satisfies readonly (readonly [string, PiPackageResourceType])[];
  return fields.flatMap(([field, type]) => {
    const resource = manifest[field];
    return (typeof resource === "string" && resource.length > 0) ||
      (Array.isArray(resource) && resource.length > 0)
      ? [type]
      : [];
  });
};

const parsePerson = (value: unknown, field: string) => {
  if (value === undefined) return undefined;
  if (typeof value === "string") return value || undefined;
  return optionalString(requireRecord(value, field).name, `${field} name`);
};

const parseLicense = (value: unknown) => {
  if (value === undefined) return undefined;
  if (typeof value === "string") return value || undefined;
  return optionalString(requireRecord(value, "license").type, "license type");
};

const parseRepository = (value: unknown) => {
  if (value === undefined) return undefined;
  const repository = typeof value === "string"
    ? value
    : optionalString(requireRecord(value, "repository").url, "repository URL");
  return repository
    ?.replace(/^git\+/, "")
    .replace(/^git:\/\/github\.com\//, "https://github.com/")
    .replace(/\.git$/, "");
};

const parseNpmSource = (source: string) => {
  const match = /^npm:((?:@[^/]+\/)?[^@]+)(?:@(.+))?$/.exec(source);
  if (!match?.[1]) throw new Error("Pi package details require an npm source.");
  return { name: match[1], requestedVersion: match[2] };
};

const parseDownloadCount = (value: unknown) =>
  requireCount(requireRecord(value, "download response").downloads, "download count");

const parseCatalogItem = (value: unknown): PiPackageCatalogItem => {
  const object = requireRecord(value, "package entry");
  const packageData = requireRecord(object.package, "package metadata");
  const downloads = requireRecord(object.downloads, "download metadata");
  if (!Array.isArray(packageData.keywords) ||
      !packageData.keywords.every((keyword) => typeof keyword === "string") ||
      !packageData.keywords.includes("pi-package")) {
    throw new Error("Package catalog returned a package without the pi-package keyword.");
  }
  const name = requireString(packageData.name, "package name");
  const publishedAt = requireString(packageData.date, "publish date");
  if (Number.isNaN(Date.parse(publishedAt))) {
    throw new Error("Package catalog returned an invalid publish date.");
  }
  const publisher = packageData.publisher === undefined
    ? undefined
    : optionalString(requireRecord(packageData.publisher, "publisher").username, "publisher name");
  const description = optionalString(packageData.description, "package description");
  return {
    ...(description ? { description } : {}),
    keywords: packageData.keywords,
    monthlyDownloads: requireCount(downloads.monthly, "monthly downloads"),
    name,
    publishedAt,
    ...(publisher ? { publisher } : {}),
    resourceTypes: resourceTypesFromKeywords(packageData.keywords),
    source: `npm:${name}`,
    version: requireString(packageData.version, "package version"),
  };
};

const fetchPreviews = async (names: readonly string[]) => {
  if (names.length === 0) return new Map<string, string>();
  const url = new URL(PI_PREVIEW_ENDPOINT);
  for (const name of names) url.searchParams.append("name", name);
  const payload = requireRecord(await fetchJson(url, "Pi package preview request"), "preview response");
  if (!Array.isArray(payload.previews)) {
    throw new Error("Package catalog returned invalid preview data.");
  }
  const previews = new Map<string, string>();
  for (const value of payload.previews) {
    const preview = requireRecord(value, "preview");
    const name = requireString(preview.name, "preview package name");
    if (preview.media === null) continue;
    const media = requireRecord(preview.media, "preview media");
    const previewUrl = new URL(
      requireString(media.url, "preview URL"),
      PI_PREVIEW_ENDPOINT,
    );
    if (previewUrl.protocol !== "https:" && previewUrl.protocol !== "http:") {
      throw new Error("Package catalog returned an invalid preview URL.");
    }
    previews.set(name, previewUrl.toString());
  }
  return previews;
};

export const searchPiPackages = async (
  request: PiPackageSearchRequest,
): Promise<PiPackageSearchResponse> => {
  const query = request.query.trim();
  const url = new URL(NPM_SEARCH_ENDPOINT);
  const terms = ["keywords:pi-package"];
  if (request.resourceType !== "all") terms.push(`keywords:${request.resourceType}`);
  if (query) terms.push(query);
  url.searchParams.set("text", terms.join(" "));
  url.searchParams.set("size", String(PAGE_SIZE));
  url.searchParams.set("from", String(request.offset));

  const payload = requireRecord(await fetchJson(url, "npm package catalog request"), "search response");
  if (!Array.isArray(payload.objects)) {
    throw new Error("Package catalog returned an invalid package list.");
  }
  const total = requireCount(payload.total, "total count");
  const parsedItems = payload.objects.map(parseCatalogItem);
  const selectedResourceType = request.resourceType;
  const items = selectedResourceType === "all"
    ? parsedItems
    : parsedItems.filter((item) => item.resourceTypes.includes(selectedResourceType));
  const previews = await fetchPreviews(items.map((item) => item.name));
  const withPreviews = items.map((item) => {
    const previewUrl = previews.get(item.name);
    return previewUrl ? { ...item, previewUrl } : item;
  });
  if (request.sort === "downloads") {
    withPreviews.sort((left, right) => right.monthlyDownloads - left.monthlyDownloads);
  } else if (request.sort === "name") {
    withPreviews.sort((left, right) => left.name.localeCompare(right.name));
  } else if (request.sort === "updated") {
    withPreviews.sort((left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt));
  }
  const nextOffset = request.offset + parsedItems.length;
  return {
    items: withPreviews,
    nextOffset: parsedItems.length > 0 && nextOffset < total ? nextOffset : null,
    total,
  };
};

export const getPiPackageDetail = async (
  source: string,
): Promise<PiPackageDetail> => {
  const { name, requestedVersion } = parseNpmSource(source);
  const encodedName = encodeURIComponent(name);
  const packageUrl = new URL(`${NPM_REGISTRY_ENDPOINT}/${encodedName}`);
  const weeklyUrl = new URL(`${NPM_DOWNLOADS_ENDPOINT}/last-week/${encodedName}`);
  const monthlyUrl = new URL(`${NPM_DOWNLOADS_ENDPOINT}/last-month/${encodedName}`);
  const [metadataValue, weeklyValue, monthlyValue] = await Promise.all([
    fetchJson(packageUrl, "npm package request"),
    fetchJson(weeklyUrl, "npm weekly downloads request"),
    fetchJson(monthlyUrl, "npm monthly downloads request"),
  ]);
  const metadata = requireRecord(metadataValue, "package metadata");
  const versions = requireRecord(metadata.versions, "package versions");
  const version = requestedVersion ?? requireString(
    requireRecord(metadata["dist-tags"], "package dist-tags").latest,
    "latest package version",
  );
  const packageData = requireRecord(versions[version], "package version");
  if (!Array.isArray(packageData.keywords) ||
      !packageData.keywords.every((keyword) => typeof keyword === "string") ||
      !packageData.keywords.includes("pi-package")) {
    throw new Error("npm returned a package without the pi-package keyword.");
  }
  const time = requireRecord(metadata.time, "package publish times");
  const publishedAt = requireString(time[version], "package publish time");
  if (Number.isNaN(Date.parse(publishedAt))) {
    throw new Error("npm returned an invalid package publish time.");
  }
  const author = parsePerson(packageData.author, "author");
  const publisher = parsePerson(packageData.publisher, "publisher");
  const description = optionalString(packageData.description, "package description");
  const homepage = optionalString(packageData.homepage, "package homepage");
  const license = parseLicense(packageData.license);
  const readme = optionalString(metadata.readme, "package README");
  const repository = parseRepository(packageData.repository);
  const dist = requireRecord(packageData.dist, "package distribution");
  const size = optionalCount(dist.unpackedSize, "unpacked size");
  const keywordTypes = resourceTypesFromKeywords(packageData.keywords);
  const previews = await fetchPreviews([name]);
  const previewUrl = previews.get(name);
  return {
    ...(author ? { author } : {}),
    dependencyCount: recordSize(packageData.dependencies, "dependencies"),
    ...(description ? { description } : {}),
    ...(homepage ? { homepage } : {}),
    keywords: packageData.keywords,
    ...(license ? { license } : {}),
    monthlyDownloads: parseDownloadCount(monthlyValue),
    name: requireString(packageData.name, "package name"),
    peerDependencyCount: recordSize(packageData.peerDependencies, "peer dependencies"),
    ...(previewUrl ? { previewUrl } : {}),
    publishedAt,
    ...(publisher ? { publisher } : {}),
    ...(readme ? { readme } : {}),
    ...(repository ? { repository } : {}),
    resourceTypes: resourceTypesFromManifest(packageData.pi, keywordTypes),
    ...(size !== undefined ? { size } : {}),
    source,
    version,
    weeklyDownloads: parseDownloadCount(weeklyValue),
  };
};
