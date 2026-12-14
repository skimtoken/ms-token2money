// SSRF-safe upstream URL validation for user-supplied base URLs

export class UrlSafetyError extends Error {
  readonly status = 400;
  readonly code = "INVALID_BASE_URL";

  constructor(message: string) {
    super(message);
    this.name = "UrlSafetyError";
  }
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "169.254.169.254",
]);

function isPrivateOrReservedIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => n < 0 || n > 255)) return true;

  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function expandIpv6Hextets(addr: string): number[] | null {
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const parseGroup = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (i === tokens.length - 1 && tok.includes(".")) {
        const ipv4Parts = tok.split(".");
        if (ipv4Parts.length !== 4 || ipv4Parts.some((p) => !/^\d{1,3}$/.test(p))) return null;
        const octets = ipv4Parts.map(Number);
        if (octets.some((o) => o < 0 || o > 255)) return null;
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };

  const left = parseGroup(halves[0]);
  const right = halves.length === 2 ? parseGroup(halves[1]) : [];
  if (!left || !right) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array(missing).fill(0), ...right];
}

function isPrivateOrReservedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return false;
  const h = expandIpv6Hextets(host);
  if (!h) return true;

  // 0000::/8 (unspecified ::, loopback ::1, IPv4-compatible ::w.x.y.z)
  if ((h[0] & 0xff00) === 0x0000) return true;
  // ::ffff:0:0/96 IPv4-mapped
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
    const ipv4 = `${(h[6] >> 8) & 0xff}.${h[6] & 0xff}.${(h[7] >> 8) & 0xff}.${h[7] & 0xff}`;
    return isPrivateOrReservedIpv4(ipv4);
  }
  if (h[0] === 0x0064 && h[1] === 0xff9b && (h[2] === 0x0001 || (h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0))) {
    return true; // 64:ff9b::/96 & 64:ff9b:1::/48 NAT64
  }
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true; // 100::/64 discard
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true; // 2001:db8::/32 documentation
  if ((h[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((h[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((h[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/**
 * Validate and normalize a user-configured upstream base URL against SSRF.
 */
export function validateSafeUpstreamBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UrlSafetyError("base_url must be a valid HTTPS URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new UrlSafetyError("base_url must use https:// protocol.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new UrlSafetyError("base_url must not contain credentials, query strings, or fragments.");
  }

  const rawHost = parsed.hostname.toLowerCase();
  if (rawHost.endsWith(".")) {
    throw new UrlSafetyError("base_url hostname must not end with a trailing dot.");
  }
  const host = rawHost.replace(/\.+$/, "");
  if (!host || !host.includes(".") || BLOCKED_HOSTNAMES.has(host)) {
    throw new UrlSafetyError("base_url hostname is not permitted.");
  }
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain")
  ) {
    throw new UrlSafetyError("base_url internal hostname is not permitted.");
  }
  if (isPrivateOrReservedIpv4(host) || isPrivateOrReservedIpv6(host)) {
    throw new UrlSafetyError("base_url cannot target private, loopback, or reserved IP ranges.");
  }

  return parsed.toString().replace(/\/+$/, "");
}
