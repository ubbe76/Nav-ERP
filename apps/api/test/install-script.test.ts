import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Installationsskriptet (scripts/installera.sh), kommandot nav
// (scripts/nav.sh) och de färdigbyggda images (.github/workflows/images.yml),
// the user 2026-12-09: someone new to Linux and Docker should be able to
// install Nav with one command. The scripts were run end to end on a clean
// Ubuntu 24.04 and Debian 12 (systemd containers, see
// .claude/rules/system.md); this guards what ties them together.

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const installer = read("scripts/installera.sh");
const nav = read("scripts/nav.sh");
const compose = read("docker-compose.yml");
const workflow = read(".github/workflows/images.yml");
const envExample = read(".env.example");

describe("installationsskriptet", () => {
  it("names the images the workflow publishes, at the version in .env", () => {
    for (const image of ["api", "web"]) {
      expect(compose).toContain(`image: ghcr.io/ubbe76/nav-erp-${image}:\${NAV_VERSION:-latest}`);
      expect(existsSync(new URL(`apps/${image}/Dockerfile`, root))).toBe(true);
    }
    expect(workflow).toMatch(/image: \[api, web\]/);
    expect(workflow).toContain("nav-erp-${{ matrix.image }}");
    expect(workflow).toContain("file: apps/${{ matrix.image }}/Dockerfile");
    expect(workflow).toMatch(/platform: \[linux\/amd64, linux\/arm64\]/);
    // A version tag publishes; latest only for a release without suffix.
    expect(workflow).toMatch(/tags: \["v\*"\]/);
    expect(workflow).toContain("latest=auto");
    expect(compose).toContain('"${WEB_PORT:-3000}:3000"');
  });

  it("lets the api migrate an empty database before compose gives up on it", () => {
    const api = compose.slice(compose.indexOf("\n  api:"), compose.indexOf("\n  web:"));
    expect(api).toMatch(/healthcheck:[\s\S]*start_period: 10m/);
  });

  it("writes only keys .env.example documents", () => {
    const written = [...installer.matchAll(/^set_env ([A-Z_]+) /gm)].map((m) => m[1]!);
    expect(written).toEqual(
      expect.arrayContaining(["POSTGRES_PASSWORD", "JWT_SECRET", "SECRETS_KEY", "SETUP_CODE", "WEB_ORIGIN", "COOKIE_SECURE", "WEB_PORT", "NAV_VERSION"])
    );
    for (const key of written) expect(envExample).toMatch(new RegExp(`^${key}=`, "m"));
  });

  it("never touches an existing installation's .env", () => {
    const check = installer.indexOf('if [ -f "$NAV_DIR/.env" ]; then');
    const copy = installer.indexOf('cp "$NAV_DIR/.env.example" "$NAV_DIR/.env"');
    expect(check).toBeGreaterThan(0);
    expect(copy).toBeGreaterThan(check);
    expect(installer.slice(check, installer.indexOf("fi", check))).toContain("exit 0");
  });

  it("asks on the terminal, not on stdin (curl … | sudo bash), and gives commands no input", () => {
    const reads = installer.split("\n").filter((line) => /\bread\b/.test(line) && !line.trim().startsWith("#"));
    expect(reads.length).toBeGreaterThan(0);
    for (const line of reads) expect(line).toContain("< /dev/tty");
    expect(installer).toContain('if ! "$@" < /dev/null >> "$LOG" 2>&1; then');
  });

  it("reads os-release in a subshell — it defines VERSION", () => {
    expect(installer).not.toMatch(/^\. \/etc\/os-release/m);
    expect(installer).toMatch(/eval "\$\(\n\s+# shellcheck disable=SC1091\n\s+\. \/etc\/os-release/);
  });

  it("checks for the images rather than trusting docker compose pull", () => {
    for (const script of [installer, nav]) {
      expect(script).toContain("docker compose config --images api web");
      expect(script).toContain("up -d --no-build");
    }
  });

  it.each(["scripts/installera.sh", "scripts/nav.sh"])("%s is executable bash that parses", (path) => {
    const text = read(path);
    expect(text.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(text).toContain("set -euo pipefail");
    expect(statSync(new URL(path, root)).mode & 0o111).not.toBe(0);
    const syntax = spawnSync("bash", ["-n", new URL(path, root).pathname], { encoding: "utf8" });
    expect(syntax.status, syntax.stderr).toBe(0);
  });

  it("nav answers every command its help names", () => {
    const help = nav.slice(nav.indexOf("cmd_hjalp() {"), nav.indexOf("\n}\n", nav.indexOf("cmd_hjalp() {")));
    const commands = [...help.matchAll(/sudo nav ([a-zäö]+)/g)].map((m) => m[1]!);
    expect(new Set(commands)).toEqual(new Set(["status", "uppdatera", "säkerhetskopia", "loggar", "starta", "stoppa", "omstart", "kod", "adress", "version"]));
    const dispatch = nav.slice(nav.lastIndexOf('case "${1:-hjälp}" in'));
    for (const command of commands) expect(dispatch).toMatch(new RegExp(`(^|\\n)\\s+(\\S+ \\| )*${command}( \\||\\))`));
  });
});
