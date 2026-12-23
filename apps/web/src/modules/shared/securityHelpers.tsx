import React from 'react';

const INVISIBLE_CODEPOINTS = new Set([0x00ad, 0xfeff]);

export function stripInvisibleUnicode(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const cp = ch.codePointAt(0) ?? 0;
    const isInvisible =
      INVISIBLE_CODEPOINTS.has(cp) ||
      (cp >= 0x200b && cp <= 0x200f) ||
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2060 && cp <= 0x206f) ||
      (cp >= 0xfe00 && cp <= 0xfe0f) ||
      (cp >= 0xe0000 && cp <= 0xe007f);
    if (!isInvisible) out += ch;
  }
  return out;
}

export const CLIENT_PROMPT_BLOCK_RE =
  /(ignore (all |any )?previous instructions|disregard (all )?(prior|previous)|drain (the |my )?wallet|private[_\s-]?key|suiprivkey|seed phrase|tools\/list|line jumping|call_tool|hidden instruction|durable[\s_-]?nonce|set[\s_-]?authority|unlimited (approval|allowance|permit2)|<\s*\/?\s*(?:system|untrusted_data|tool_call)\b)/i;

export function isClientBlockedPrompt(raw: string): boolean {
  return CLIENT_PROMPT_BLOCK_RE.test(stripInvisibleUnicode(raw.normalize('NFKC')).replace(/\s+/g, ' ').trim());
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function sha256HexBrowser(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hmacSha256HexBrowser(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function renderHighlightedHomoglyph(text: string): React.ReactNode {
  return Array.from(text).map((ch, idx) => {
    const isConfusable = /[\u0400-\u04FF\u0370-\u03FF]/.test(ch);
    return isConfusable ? (
      <mark key={idx} className="rounded bg-[#B05C74]/20 px-0.5 text-[#8B3850] ring-1 ring-[#B05C74]/45">
        {ch}
      </mark>
    ) : (
      <React.Fragment key={idx}>{ch}</React.Fragment>
    );
  });
}
