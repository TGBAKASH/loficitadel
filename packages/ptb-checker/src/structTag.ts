/**
 * Generic-aware Move struct/type tag parser (`structTag.ts`).
 *
 * Replaces naive `.split('::')` which breaks on nested generics such as:
 *   `0x2::coin::Coin<0x2::sui::SUI>`
 *   `0x2::balance::Balance<0xabc::pool::Pool<0x2::sui::SUI, 0xdba3...::usdc::USDC>>`
 */

const MOVE_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEX_ADDR_RE = /^0x[0-9a-fA-F]{1,64}$/;
const PRIMITIVE_TYPES = new Set(['bool', 'u8', 'u16', 'u32', 'u64', 'u128', 'u256', 'address', 'signer']);
const MAX_TYPE_DEPTH = 16;

export interface ParsedStructTag {
  readonly kind: 'struct';
  readonly address: string; // normalized 64-hex `0x...`
  readonly module: string;
  readonly name: string;
  readonly typeParams: readonly ParsedTypeTag[];
}

export type ParsedTypeTag =
  | { readonly kind: 'primitive'; readonly name: string }
  | { readonly kind: 'vector'; readonly element: ParsedTypeTag }
  | ParsedStructTag;

export function normalizeHexAddress64(addr: string): string | null {
  const clean = addr.trim();
  if (!HEX_ADDR_RE.test(clean)) return null;
  const body = clean.slice(2).toLowerCase();
  return `0x${body.padStart(64, '0')}`;
}

/** Splits comma-separated generic arguments strictly at bracket depth 0. */
export function splitTopLevelTypeArgs(inner: string): string[] | null {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '<') {
      depth += 1;
      if (depth > MAX_TYPE_DEPTH) return null;
    } else if (ch === '>') {
      depth -= 1;
      if (depth < 0) return null;
    } else if (ch === ',' && depth === 0) {
      const seg = inner.slice(start, i).trim();
      if (!seg) return null;
      out.push(seg);
      start = i + 1;
    }
  }
  if (depth !== 0) return null;
  const tail = inner.slice(start).trim();
  if (!tail) return null;
  out.push(tail);
  return out;
}

/** Finds top-level `::` delimiter positions outside `<...>` generic lists. */
function findTopLevelColons(raw: string): number[] | null {
  const positions: number[] = [];
  let depth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '<') {
      depth += 1;
      if (depth > MAX_TYPE_DEPTH) return null;
    } else if (ch === '>') {
      depth -= 1;
      if (depth < 0) return null;
    } else if (ch === ':' && raw[i + 1] === ':' && depth === 0) {
      positions.push(i);
      i += 1;
    }
  }
  return depth === 0 ? positions : null;
}

export function parseTypeTag(raw: string, depth = 0): ParsedTypeTag | null {
  if (depth > MAX_TYPE_DEPTH || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return null;

  if (PRIMITIVE_TYPES.has(trimmed)) {
    return { kind: 'primitive', name: trimmed };
  }

  if (trimmed.startsWith('vector<') && trimmed.endsWith('>')) {
    const inner = trimmed.slice('vector<'.length, -1).trim();
    const element = parseTypeTag(inner, depth + 1);
    return element ? { kind: 'vector', element } : null;
  }

  const colons = findTopLevelColons(trimmed);
  if (!colons || colons.length !== 2) return null;

  const addrRaw = trimmed.slice(0, colons[0]).trim();
  const modRaw = trimmed.slice(colons[0]! + 2, colons[1]).trim();
  const rest = trimmed.slice(colons[1]! + 2).trim();

  const address = normalizeHexAddress64(addrRaw);
  if (!address || !MOVE_IDENT_RE.test(modRaw)) return null;

  const ltIdx = rest.indexOf('<');
  if (ltIdx === -1) {
    if (!MOVE_IDENT_RE.test(rest)) return null;
    return { kind: 'struct', address, module: modRaw, name: rest, typeParams: [] };
  }

  if (!rest.endsWith('>')) return null;
  const name = rest.slice(0, ltIdx).trim();
  if (!MOVE_IDENT_RE.test(name)) return null;
  const argText = rest.slice(ltIdx + 1, -1).trim();
  if (!argText) return null;
  const parts = splitTopLevelTypeArgs(argText);
  if (!parts) return null;

  const typeParams: ParsedTypeTag[] = [];
  for (const part of parts) {
    const parsed = parseTypeTag(part, depth + 1);
    if (!parsed) return null;
    typeParams.push(parsed);
  }
  return { kind: 'struct', address, module: modRaw, name, typeParams };
}

export function parseStructTag(raw: string): ParsedStructTag | null {
  const parsed = parseTypeTag(raw);
  return parsed?.kind === 'struct' ? parsed : null;
}

export function formatTypeTag(tag: ParsedTypeTag, lowercaseIdentifiers = false): string {
  if (tag.kind === 'primitive') return tag.name;
  if (tag.kind === 'vector') return `vector<${formatTypeTag(tag.element, lowercaseIdentifiers)}>`;
  const mod = lowercaseIdentifiers ? tag.module.toLowerCase() : tag.module;
  const name = lowercaseIdentifiers ? tag.name.toLowerCase() : tag.name;
  if (tag.typeParams.length === 0) return `${tag.address}::${mod}::${name}`;
  return `${tag.address}::${mod}::${name}<${tag.typeParams.map((p) => formatTypeTag(p, lowercaseIdentifiers)).join(', ')}>`;
}

/**
 * Returns canonical normalized Move type tag (64-hex padded lowercase address +
 * normalized nested generic type arguments). Returns `null` if malformed.
 */
export function normalizeStructTag(
  raw: string,
  options: { lowercaseIdentifiers?: boolean } = {},
): string | null {
  const parsed = parseTypeTag(raw);
  if (!parsed) return null;
  return formatTypeTag(parsed, Boolean(options.lowercaseIdentifiers));
}

export function extractPackagesFromTypeTag(tag: ParsedTypeTag, out = new Set<string>()): Set<string> {
  if (tag.kind === 'vector') {
    extractPackagesFromTypeTag(tag.element, out);
  } else if (tag.kind === 'struct') {
    out.add(tag.address);
    for (const p of tag.typeParams) extractPackagesFromTypeTag(p, out);
  }
  return out;
}

export function extractPackagesFromStructTags(types: readonly string[]): string[] {
  const out = new Set<string>();
  for (const t of types) {
    const parsed = parseTypeTag(t);
    if (parsed) {
      extractPackagesFromTypeTag(parsed, out);
    } else {
      for (const m of t.match(/0x[0-9a-fA-F]{1,64}(?=::)/g) ?? []) {
        const norm = normalizeHexAddress64(m);
        if (norm) out.add(norm);
      }
    }
  }
  return Array.from(out);
}

export const CANONICAL_SUI_TYPE =
  '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';

export function isCanonicalNativeSuiTypeTag(raw: string): boolean {
  const parsed = parseStructTag(raw);
  return (
    parsed !== null &&
    parsed.address === '0x0000000000000000000000000000000000000000000000000000000000000002' &&
    parsed.module === 'sui' &&
    parsed.name === 'SUI' &&
    parsed.typeParams.length === 0
  );
}
