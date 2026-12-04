import { describe, expect, it } from "vitest";
import { isLocalAddress, trustProxyFromEnv, trustProxyHops } from "../src/modules/auth/service/trust-proxy.js";

describe("isLocalAddress", () => {
  it("accepts loopback, private, link-local and unique-local addresses", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.18.0.4", "192.168.1.163", "169.254.1.1", "::1", "fd00::5", "fe80::1"]) {
      expect(isLocalAddress(a), a).toBe(true);
    }
  });

  it("accepts an IPv4 peer written as IPv4-mapped IPv6", () => {
    expect(isLocalAddress("::ffff:172.18.0.4")).toBe(true);
    expect(isLocalAddress("::FFFF:203.0.113.7")).toBe(false);
  });

  it("refuses public addresses and things that are not addresses", () => {
    for (const a of ["203.0.113.7", "172.32.0.1", "100.64.0.1", "2001:db8::1", "", "localhost", "not-an-ip"]) {
      expect(isLocalAddress(a), a).toBe(false);
    }
  });
});

describe("trustProxyHops", () => {
  it("trusts the local peer and the given number of hops after it", () => {
    const one = trustProxyHops(1);
    expect(one("172.18.0.4", 0)).toBe(true);
    expect(one("203.0.113.7", 1)).toBe(false);

    const two = trustProxyHops(2);
    expect(two("172.18.0.4", 0)).toBe(true);
    expect(two("198.51.100.1", 1)).toBe(true);
    expect(two("203.0.113.7", 2)).toBe(false);
  });

  it("never trusts a peer that is not local, whatever the count", () => {
    expect(trustProxyHops(1)("203.0.113.7", 0)).toBe(false);
    expect(trustProxyHops(5)("198.51.100.9", 0)).toBe(false);
  });
});

describe("trustProxyFromEnv", () => {
  it("reads empty, false and 0 as no trust", () => {
    for (const raw of [undefined, "", "  ", "false", "0"]) expect(trustProxyFromEnv(raw), String(raw)).toBe(false);
  });

  it("passes true and address lists on to Fastify", () => {
    expect(trustProxyFromEnv("true")).toBe(true);
    expect(trustProxyFromEnv(" 10.0.0.1, 192.168.0.0/16 ")).toBe("10.0.0.1, 192.168.0.0/16");
  });

  it("turns a hop count into a function, never a bare number (Fastify 5.12 trusts nobody for those)", () => {
    const fn = trustProxyFromEnv("1");
    expect(typeof fn).toBe("function");
    expect((fn as (a: string, i: number) => boolean)("172.18.0.4", 0)).toBe(true);
    expect((fn as (a: string, i: number) => boolean)("203.0.113.7", 0)).toBe(false);
  });
});
