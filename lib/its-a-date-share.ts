import { ITS_A_DATE_URL } from "./its-a-date";

/**
 * It's a Date shared plans without a server (HINGE-MODEL.md, "Contract for
 * section 1 without a server").
 *
 *   Plan link:  https://koinophobialabs.com/its-a-date/p#<b64url(deflate-raw(JSON))>
 *   Reply link: https://koinophobialabs.com/its-a-date/r#<b64url(deflate-raw(JSON))>
 *
 * The data rides only in the URL fragment, which browsers never send to the
 * server. This module reads and writes that fragment and nothing else: no
 * logging, no analytics, no storage. The iOS and Android apps produce and
 * consume the same formats, so the shapes below are the contract.
 */
export const ITS_A_DATE_PLAN_URL = `${ITS_A_DATE_URL}/p`;
export const ITS_A_DATE_REPLY_URL = `${ITS_A_DATE_URL}/r`;

/** "Each link is capped at 2 KB." Applied to the fragment we read and to the whole link we build. */
export const MAX_LINK_BYTES = 2048;
/** Inflated JSON larger than this is refused, so a tiny fragment cannot expand into a huge one. */
export const MAX_JSON_BYTES = 16 * 1024;
/** "A word is at most 80 characters" (counted in Unicode code points). */
export const MAX_WORD_CHARS = 80;
export const MAX_STOPS = 30;

export type SharedStop = { id: string; n: string; k: string; at: string; a: string };
export type SharedPlan = { v: 1; id: string; t: string; d: string; from: string; s: SharedStop[] };
export type Reaction = { s: string; h: boolean; w?: string };
export type PlanReply = { v: 1; id: string; from: string; r: Reaction[] };

export type DecodeFailure = "missing" | "too-long" | "malformed";
export type Decoded<T> = { ok: true; value: T } | { ok: false; reason: DecodeFailure };

// ---------------------------------------------------------------- base64url

export function b64urlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Accepts unpadded or padded base64url. Throws on anything else. */
export function b64urlDecode(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(text)) throw new Error("not base64url");
  const bare = text.replace(/=+$/, "");
  if (bare.length % 4 === 1) throw new Error("bad base64url length");
  const binary = atob(bare.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(bare.length / 4) * 4, "="));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------- deflate-raw

async function pipeThrough(bytes: Uint8Array, stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> }, maxOut: number): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  writer.write(bytes as BufferSource).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxOut) {
      reader.cancel().catch(() => {});
      throw new Error("inflated data too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

function nativeStream(kind: "compress" | "decompress", format: CompressionFormat) {
  try {
    if (kind === "compress" && typeof CompressionStream === "function") return new CompressionStream(format);
    if (kind === "decompress" && typeof DecompressionStream === "function") return new DecompressionStream(format);
  } catch {
    // The format is not supported here (older browsers); use the fallback.
  }
  return null;
}

/** Raw DEFLATE (RFC 1951). Falls back to valid "stored" blocks where CompressionStream lacks deflate-raw. */
export async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = nativeStream("compress", "deflate-raw");
  if (stream) {
    try { return await pipeThrough(bytes, stream, Number.MAX_SAFE_INTEGER); } catch { /* fall through */ }
  }
  return deflateStored(bytes);
}

export function deflateStored(bytes: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(bytes.length / 0xffff));
  const out = new Uint8Array(bytes.length + blocks * 5);
  let o = 0;
  for (let b = 0; b < blocks; b++) {
    const chunk = bytes.subarray(b * 0xffff, (b + 1) * 0xffff);
    out[o++] = b === blocks - 1 ? 1 : 0; // BFINAL, BTYPE=00
    out[o++] = chunk.length & 0xff; out[o++] = chunk.length >> 8;
    out[o++] = ~chunk.length & 0xff; out[o++] = (~chunk.length >> 8) & 0xff;
    out.set(chunk, o); o += chunk.length;
  }
  return out;
}

/**
 * Inflates raw DEFLATE. Uses DecompressionStream('deflate-raw') when the
 * browser has it, otherwise the small inflater below. If raw fails, a zlib
 * wrapper (RFC 1950) is tolerated too, in case an app's "deflate" adds one.
 */
export async function inflate(bytes: Uint8Array, maxOut = MAX_JSON_BYTES): Promise<Uint8Array> {
  try {
    return await inflateWith("deflate-raw", bytes, maxOut);
  } catch (rawError) {
    if (looksLikeZlib(bytes)) return inflateWith("deflate", bytes, maxOut);
    throw rawError;
  }
}

async function inflateWith(format: "deflate-raw" | "deflate", bytes: Uint8Array, maxOut: number): Promise<Uint8Array> {
  const stream = nativeStream("decompress", format);
  if (stream) return pipeThrough(bytes, stream, maxOut);
  return inflateRawJs(format === "deflate" ? bytes.subarray(2) : bytes, maxOut);
}

function looksLikeZlib(bytes: Uint8Array): boolean {
  return bytes.length > 6 && (bytes[0] & 0x0f) === 8 && bytes[0] >> 4 <= 7 && ((bytes[0] << 8) | bytes[1]) % 31 === 0 && (bytes[1] & 0x20) === 0;
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

type Huffman = { counts: Uint16Array; symbols: Uint16Array };

function huffman(lengths: ArrayLike<number>): Huffman {
  const counts = new Uint16Array(16);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]]++;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let len = 1; len < 16; len++) offsets[len] = offsets[len - 1] + counts[len - 1];
  const symbols = new Uint16Array(lengths.length);
  for (let s = 0; s < lengths.length; s++) if (lengths[s]) symbols[offsets[lengths[s]]++] = s;
  return { counts, symbols };
}

/** A small RFC 1951 inflater (after zlib's puff.c), used only where DecompressionStream lacks deflate-raw. */
export function inflateRawJs(data: Uint8Array, maxOut = MAX_JSON_BYTES): Uint8Array {
  let pos = 0, bitBuf = 0, bitCount = 0, outLen = 0;
  let out = new Uint8Array(Math.min(maxOut, Math.max(1024, data.length * 4)));
  const bits = (n: number) => {
    let value = 0;
    for (let i = 0; i < n; i++) {
      if (bitCount === 0) {
        if (pos >= data.length) throw new Error("unexpected end of data");
        bitBuf = data[pos++]; bitCount = 8;
      }
      value |= (bitBuf & 1) << i; bitBuf >>= 1; bitCount--;
    }
    return value;
  };
  const push = (byte: number) => {
    if (outLen >= maxOut) throw new Error("inflated data too large");
    if (outLen === out.length) { const grown = new Uint8Array(Math.min(maxOut, out.length * 2)); grown.set(out); out = grown; }
    out[outLen++] = byte;
  };
  const decode = (h: Huffman) => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = h.counts[len];
      if (code - count < first) return h.symbols[index + (code - first)];
      index += count; first += count; first <<= 1; code <<= 1;
    }
    throw new Error("bad huffman code");
  };
  let fixed: [Huffman, Huffman] | null = null;
  let final = 0;
  do {
    final = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitCount = 0;
      if (pos + 4 > data.length) throw new Error("unexpected end of data");
      const len = data[pos] | (data[pos + 1] << 8), nlen = data[pos + 2] | (data[pos + 3] << 8);
      pos += 4;
      if (len !== (~nlen & 0xffff) || pos + len > data.length) throw new Error("bad stored block");
      for (let i = 0; i < len; i++) push(data[pos++]);
      continue;
    }
    let lit: Huffman, dist: Huffman;
    if (type === 1) {
      if (!fixed) {
        const l = new Uint8Array(288);
        l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
        fixed = [huffman(l), huffman(new Uint8Array(30).fill(5))];
      }
      [lit, dist] = fixed;
    } else if (type === 2) {
      const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
      const clLengths = new Uint8Array(19);
      for (let i = 0; i < ncode; i++) clLengths[CL_ORDER[i]] = bits(3);
      const cl = huffman(clLengths);
      const lengths = new Uint8Array(nlen + ndist);
      for (let i = 0; i < nlen + ndist;) {
        const sym = decode(cl);
        if (sym < 16) { lengths[i++] = sym; continue; }
        let repeat = 0, value = 0;
        if (sym === 16) { if (i === 0) throw new Error("bad repeat"); value = lengths[i - 1]; repeat = 3 + bits(2); }
        else if (sym === 17) repeat = 3 + bits(3);
        else repeat = 11 + bits(7);
        if (i + repeat > nlen + ndist) throw new Error("bad lengths");
        while (repeat--) lengths[i++] = value;
      }
      lit = huffman(lengths.subarray(0, nlen));
      dist = huffman(lengths.subarray(nlen));
    } else {
      throw new Error("bad block type");
    }
    for (;;) {
      const sym = decode(lit);
      if (sym < 256) { push(sym); continue; }
      if (sym === 256) break;
      const li = sym - 257;
      if (li >= 29) throw new Error("bad length");
      const length = LEN_BASE[li] + bits(LEN_EXTRA[li]);
      const di = decode(dist);
      if (di >= 30) throw new Error("bad distance");
      const distance = DIST_BASE[di] + bits(DIST_EXTRA[di]);
      if (distance > outLen) throw new Error("distance too far back");
      for (let i = 0; i < length; i++) push(out[outLen - distance]);
    }
  } while (!final);
  return out.slice(0, outLen);
}

// ---------------------------------------------------------------- validation

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A string field: required ones must be non-empty, optional ones default to "". Caps length for display. */
function str(value: unknown, required: boolean, cap = 200): string | null {
  if (value === undefined || value === null) return required ? null : "";
  if (typeof value !== "string") return null;
  const clean = stripControls(value).trim();
  if (required && !clean) return null;
  return Array.from(clean).slice(0, cap).join("");
}

// C0/C1 controls and bidi overrides never belong in a name or a word.
function stripControls(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, " ");
}

export function parsePlan(value: unknown): SharedPlan | null {
  if (!isRecord(value) || value.v !== 1 || !Array.isArray(value.s)) return null;
  const id = str(value.id, true, 128), t = str(value.t, false), d = str(value.d, false, 40), from = str(value.from, false, 40);
  if (id === null || t === null || d === null || from === null) return null;
  if (value.s.length === 0 || value.s.length > MAX_STOPS) return null;
  const seen = new Set<string>();
  const s: SharedStop[] = [];
  for (const raw of value.s) {
    if (!isRecord(raw)) return null;
    const stop = { id: str(raw.id, true, 128), n: str(raw.n, true), k: str(raw.k, false, 40), at: str(raw.at, false, 10), a: str(raw.a, false) };
    if (stop.id === null || stop.n === null || stop.k === null || stop.at === null || stop.a === null) return null;
    if (seen.has(stop.id)) return null;
    seen.add(stop.id);
    s.push(stop as SharedStop);
  }
  return { v: 1, id, t, d, from, s };
}

export function parseReply(value: unknown): PlanReply | null {
  if (!isRecord(value) || value.v !== 1 || !Array.isArray(value.r)) return null;
  const id = str(value.id, true, 128), from = str(value.from, false, 40);
  if (id === null || from === null || value.r.length > MAX_STOPS) return null;
  const r: Reaction[] = [];
  for (const raw of value.r) {
    if (!isRecord(raw) || typeof raw.h !== "boolean") return null;
    const s = str(raw.s, true, 128), w = str(raw.w, false, MAX_WORD_CHARS);
    if (s === null || w === null) return null;
    r.push(w ? { s, h: raw.h, w } : { s, h: raw.h });
  }
  return { v: 1, id, from, r };
}

/** Trims a word to the contract's limit, as code points, with controls removed. */
export function cleanWord(word: string): string {
  return Array.from(stripControls(word).trim()).slice(0, MAX_WORD_CHARS).join("");
}

// ---------------------------------------------------------------- links

export async function encodePayload(value: unknown): Promise<string> {
  return b64urlEncode(await deflateRaw(new TextEncoder().encode(JSON.stringify(value))));
}

async function decodeFragment<T>(hash: string, parse: (value: unknown) => T | null): Promise<Decoded<T>> {
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!fragment) return { ok: false, reason: "missing" };
  if (fragment.length > MAX_LINK_BYTES) return { ok: false, reason: "too-long" };
  try {
    const json = new TextDecoder("utf-8", { fatal: true }).decode(await inflate(b64urlDecode(fragment)));
    const value = parse(JSON.parse(json));
    return value ? { ok: true, value } : { ok: false, reason: "malformed" };
  } catch {
    return { ok: false, reason: "malformed" };
  }
}

export const decodePlanFragment = (hash: string) => decodeFragment(hash, parsePlan);
export const decodeReplyFragment = (hash: string) => decodeFragment(hash, parseReply);

export async function buildPlanLink(plan: SharedPlan): Promise<string> {
  return `${ITS_A_DATE_PLAN_URL}#${await encodePayload(plan)}`;
}

/** Builds the reply link, or null when it would go over the 2 KB cap. */
export async function buildReplyLink(reply: PlanReply): Promise<string | null> {
  const link = `${ITS_A_DATE_REPLY_URL}#${await encodePayload(reply)}`;
  return new TextEncoder().encode(link).length > MAX_LINK_BYTES ? null : link;
}

/** The reply for a plan: one entry per stop that has a heart or a word, in plan order. */
export function makeReply(plan: SharedPlan, from: string, reactions: Record<string, { h: boolean; w: string }>): PlanReply {
  const r: Reaction[] = [];
  for (const stop of plan.s) {
    const reaction = reactions[stop.id];
    if (!reaction) continue;
    const w = cleanWord(reaction.w);
    if (!reaction.h && !w) continue;
    r.push(w ? { s: stop.id, h: reaction.h, w } : { s: stop.id, h: reaction.h });
  }
  return { v: 1, id: plan.id, from: Array.from(stripControls(from).trim()).slice(0, 40).join(""), r };
}

// ---------------------------------------------------------------- display

const KIND_TO_CATEGORY: Record<string, string> = {
  arcade: "active", axe: "active", bowling: "active", climbing: "active", kayak: "active", minigolf: "active", skating: "active",
  cooking: "class", dance: "class", painting: "class", pottery: "class",
  cafe: "coffee",
  bookstore: "culture", cinema: "culture", comedy: "culture", drivein: "culture", gallery: "culture", museum: "culture", musicvenue: "culture", theater: "culture",
  bakery: "dessert", dessertbar: "dessert", gelato: "dessert",
  brewery: "drinks", mocktailbar: "drinks", rooftop: "drinks", winebar: "drinks",
  bistro: "food", brunch: "food", farmstand: "food", foodtrucks: "food", noodles: "food", tacos: "food",
  gamecafe: "games",
  home: "home",
  farmersmarket: "market", nightmarket: "market",
  beach: "outdoors", darksky: "outdoors", firepit: "outdoors", garden: "outdoors", lake: "outdoors", park: "outdoors",
  promenade: "outdoors", scenicdrive: "outdoors", trail: "outdoors", viewpoint: "outdoors",
  festival: "seasonal", holidaylights: "seasonal", iceskating: "seasonal", orchard: "seasonal", pumpkinpatch: "seasonal",
};
const CATEGORIES = new Set(Object.values(KIND_TO_CATEGORY));

/** One painting per stop kind. `k` may be a catalogue kind ("winebar") or a category ("drinks"). */
export function paintingFor(kind: string): string {
  const key = kind.toLowerCase();
  const category = CATEGORIES.has(key) ? key : KIND_TO_CATEGORY[key];
  return `/its-a-date/art/${category ?? "mode-together"}.webp`;
}

/** "19:00" → "7 pm", "19:30" → "7:30 pm"; anything else → "". */
export function displayTime(at: string): string {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(at);
  if (!match) return "";
  const hour = Number(match[1]), minute = match[2];
  const h12 = hour % 12 || 12;
  return `${h12}${minute === "00" ? "" : `:${minute}`} ${hour < 12 ? "am" : "pm"}`;
}

/** The calendar date written in the ISO start, e.g. "Saturday, December 5". Never shifted by the viewer's time zone. */
export function displayDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== Number(match[3])) return "";
  return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}
