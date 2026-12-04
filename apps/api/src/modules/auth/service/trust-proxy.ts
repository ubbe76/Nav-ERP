import { BlockList, isIPv4 } from "node:net";

// TRUST_PROXY → Fastify's trustProxy (who may say where a request came
// from in X-Forwarded-For; req.ip, and with it the per-IP credential
// throttle, follows). Empty/"false" = nobody: req.ip is the socket peer
// (the web container) and the per-IP throttle stays off. "true" = everyone,
// a comma-separated list = those proxy addresses/CIDRs (Fastify's own
// parsing).
//
// A hop count ("1", what README and .env.example recommend) is Nav's own:
// Fastify 5.12 stopped honouring numbers — it now trusts nobody, silently,
// so every request would share the web container's address and 30 failed
// logins from anyone would lock everyone out. Fastify's reason was that a
// bare count never checks the immediate peer, so a client that reaches the
// server directly picks its own address. Here the peer (hop 0) must be a
// loopback/private/link-local address — the web container over the Docker
// network, which passes the reverse proxy's X-Forwarded-For on untouched —
// and then the next n-1 hops are trusted, as before: "1" = the proxy's last
// X-Forwarded-For entry is the client.
export type TrustProxyFunction = (address: string, hop: number) => boolean;
export type TrustProxySetting = boolean | string | TrustProxyFunction;

const LOCAL = new BlockList();
LOCAL.addSubnet("127.0.0.0", 8, "ipv4"); // loopback
LOCAL.addSubnet("10.0.0.0", 8, "ipv4"); // private (RFC 1918) — Docker's networks
LOCAL.addSubnet("172.16.0.0", 12, "ipv4");
LOCAL.addSubnet("192.168.0.0", 16, "ipv4");
LOCAL.addSubnet("169.254.0.0", 16, "ipv4"); // link-local
LOCAL.addAddress("::1", "ipv6");
LOCAL.addSubnet("fc00::", 7, "ipv6"); // unique local
LOCAL.addSubnet("fe80::", 10, "ipv6"); // link-local

export function isLocalAddress(address: string): boolean {
  // An IPv4 peer on a dual-stack socket arrives as ::ffff:a.b.c.d.
  const plain = address.toLowerCase().startsWith("::ffff:") ? address.slice(7) : address;
  try {
    return LOCAL.check(plain, isIPv4(plain) ? "ipv4" : "ipv6");
  } catch {
    return false; // not an IP address at all
  }
}

export function trustProxyHops(hops: number): TrustProxyFunction {
  return (address, hop) => (hop === 0 ? isLocalAddress(address) : hop < hops);
}

export function trustProxyFromEnv(raw: string | undefined = process.env.TRUST_PROXY): TrustProxySetting {
  const value = raw?.trim();
  if (!value || value === "false") return false;
  if (value === "true") return true;
  if (/^\d+$/.test(value)) return Number(value) === 0 ? false : trustProxyHops(Number(value));
  return value;
}
