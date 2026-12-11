type CatalogTrack = Readonly<{ id: string; path: string }>;
type PrefixMapping = Readonly<{ sourceRoot: string; windowsRoot: string }>;
type Row = Readonly<{ line: number; source: string }>;
type PlannedRow =
  | (Row & { status: "matched"; track: CatalogTrack })
  | (Row & { status: "unmapped" | "missing" | "ambiguous" | "invalid" });

const maxPlaylistSize = 2 * 1024 * 1024;
const maxStagedCharacters = 8 * 1024 * 1024;
const invalidSegment = /[<>:"|?*\\/\u0000-\u001f\u007f]|[. ]$/u;
const reservedName = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/iu;

function validSegment(value: string) {
  return value.length > 0 && !invalidSegment.test(value) && !reservedName.test(value.split(".", 1)[0].trimEnd());
}

function windowsPath(input: string) {
  const path = input.replaceAll("/", "\\");
  if (!/^[A-Za-z]:\\/u.test(path) || path.length > 32767) return null;
  const tail = path.slice(3);
  if (tail && !tail.split("\\").every(validSegment)) return null;
  return path[0].toUpperCase() + path.slice(1);
}

// Use ASCII folding only; do not guess that different Unicode spellings or
// different extensions are the same track.
function windowsKey(path: string) {
  return path.replace(/[A-Z]/gu, (character) => character.toLowerCase());
}

function parsePlaylist(text: string): Row[] {
  if (text.length > maxPlaylistSize) throw new RangeError("Playlist exceeds the staging limit.");
  return text.replace(/^\uFEFF/u, "").split(/\r\n|\n|\r/u).flatMap((source, index) =>
    !source.trim() || source.trimStart().startsWith("#") ? [] : [{ source, line: index + 1 }],
  );
}

/** A dry run: resolve ordered rows against a caller-supplied catalog, without I/O. */
export function planSamsungPlaylist(text: string, mapping: PrefixMapping, catalog: readonly CatalogTrack[]) {
  const prefix = mapping.sourceRoot.replace(/\/$/u, "");
  const rootPath = mapping.windowsRoot;
  const root = windowsPath(rootPath.length > 3 ? rootPath.replace(/[\\/]$/u, "") : rootPath);
  if (!prefix.startsWith("/") || !prefix.slice(1).split("/").every(validSegment) || !root) {
    throw new TypeError("Use an explicit source folder and a Windows drive folder.");
  }

  const index = new Map<string, CatalogTrack[]>();
  for (const track of catalog) {
    const path = windowsPath(track.path);
    if (!path || path.endsWith("\\")) continue;
    const key = windowsKey(path);
    const previous = index.get(key);
    const entry = { id: track.id, path };
    if (previous) previous.push(entry);
    else index.set(key, [entry]);
  }

  const rows = parsePlaylist(text).map((row): PlannedRow => {
    if (!row.source.startsWith(prefix + "/")) return { ...row, status: "unmapped" };
    const relative = row.source.slice(prefix.length + 1).split("/");
    if (!relative.every(validSegment)) return { ...row, status: "invalid" };
    const path = windowsPath(root.replace(/\\$/u, "") + "\\" + relative.join("\\"));
    if (!path) return { ...row, status: "invalid" };
    const matches = index.get(windowsKey(path)) ?? [];
    if (matches.length === 1) return { ...row, status: "matched", track: matches[0] };
    return { ...row, status: matches.length ? "ambiguous" : "missing" };
  });

  // Refuse to silently publish a partial or empty playlist. Preserve repeat
  // entries and order independently of any future file transfer/deduplication.
  const lines: string[] = [];
  for (const row of rows) {
    if (row.status === "matched") lines.push(row.track.path);
  }
  let stagedM3u: string | null = null;
  if (lines.length > 0 && lines.length === rows.length) {
    const characters = lines.reduce((size, line) => size + line.length + 2, 9);
    if (characters > maxStagedCharacters) throw new RangeError("Staged playlist exceeds the output limit.");
    stagedM3u = ["#EXTM3U", ...lines, ""].join("\r\n");
  }
  return { rows, stagedM3u };
}
