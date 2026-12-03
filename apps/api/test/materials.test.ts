import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { auditLog, db, materials, permissionGroups, suppliers } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { createMaterialRepository } from "../src/modules/material/repository/material.repository.js";
import { createMaterialService, MaterialLibraryEntryMissingError } from "../src/modules/material/service/material.service.js";
import { resetMaterialLibrarySchema } from "@navet/shared";
import { parsed } from "./helpers/parsed.js";
import type { MaterialLibraryEntry } from "../src/modules/material/service/material-library.js";
import { MATERIAL_LIBRARY, MATERIAL_LIBRARY_VERSION } from "../src/modules/material/data/material-library.js";

// Material och densitet through the real app: the register, Hämta Navs
// materiallista (idempotent, never over a user's change — also when the
// change commits while the import waits for the row — and the rows from
// FreeCAD's library it does not take over, 0244), the supplier's
// handelsdensitet and the lookup, permissions, validation, Vikt per meter
// on the article, the article's material and form (0242) with the delete
// that moves the articles to a replacement, and Andra beteckningar (0243).
// The bundled list's own checks: material-library.test.ts.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE material_supplier_densities, materials, suppliers, articles, audit_log, user_settings, users CASCADE`;
const DELETE_GROUPS = sql`DELETE FROM permission_groups WHERE code LIKE 'MAT%'`;

let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  app = buildApp();
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});
afterAll(async () => {
  await app.close();
  await db.execute(TRUNCATE);
  await db.execute(DELETE_GROUPS);
});

async function login(email: string) {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
  return `session=${res.cookies.find((c) => c.name === "session")!.value}`;
}

async function cookieWith(permissions: string[], name: string) {
  const [group] = await db
    .insert(permissionGroups)
    .values({ code: `MAT${crypto.randomUUID().slice(0, 6)}`, name, permissions })
    .returning();
  const email = `${name.toLowerCase()}-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name, role: "user", permissionGroupId: group!.id });
  return login(email);
}

async function adminCookie() {
  const email = `admin-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Admin", role: "admin" });
  return login(email);
}

function api(cookie: string) {
  const call = (method: InjectOptions["method"], url: string, payload?: InjectOptions["payload"]) =>
    app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, payload });
  return {
    get: (url: string) => call("GET", url),
    post: (url: string, payload?: InjectOptions["payload"]) => call("POST", url, payload),
    patch: (url: string, payload?: InjectOptions["payload"]) => call("PATCH", url, payload),
    put: (url: string, payload?: InjectOptions["payload"]) => call("PUT", url, payload),
    delete: (url: string, payload?: InjectOptions["payload"]) => call("DELETE", url, payload),
  };
}

async function supplier(number: string, name: string) {
  const [row] = await db.insert(suppliers).values({ supplierNumber: number, name }).returning();
  return row!;
}

async function auditActions(action: string) {
  return db.select().from(auditLog).where(eq(auditLog.action, action));
}

async function byNumber(client: ReturnType<typeof api>, number: string) {
  const res = await client.get(`/materials?search=${encodeURIComponent(number)}`);
  expect(res.statusCode).toBe(200);
  return res.json().rows.find((r: { materialNumber: string | null }) => r.materialNumber === number);
}

// A bundled entry by its material number (the list is the data; the tests
// read their expectations from it).
function libraryEntry(materialNumber: string): MaterialLibraryEntry {
  const entry = MATERIAL_LIBRARY.find((e) => e.materialNumber === materialNumber);
  expect(entry, materialNumber).toBeDefined();
  return entry!;
}

const density4 = (value: number) => value.toFixed(4);

// An entry of the tests' own (the service takes its list).
function ownEntry(patch: Partial<MaterialLibraryEntry> & Pick<MaterialLibraryEntry, "id">): MaterialLibraryEntry {
  return {
    name: "S275JR",
    category: "Stål",
    kind: "Konstruktionsstål",
    materialNumber: "1.0044",
    standardCode: "EN 10025-2",
    physicalDensity: 7.85,
    designations: [],
    ...patch,
  };
}

const serviceWith = (library: readonly MaterialLibraryEntry[]) => createMaterialService(createMaterialRepository(db), createAuditRepository(db), library);

describe("Hämta Navs materiallista", () => {
  it("creates every entry once; a second run writes nothing (idempotent) and logs nothing", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const first = await artiklar.post("/materials/library-import");
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      materials: MATERIAL_LIBRARY.length,
      created: MATERIAL_LIBRARY.length,
      updated: 0,
      unchanged: 0,
      keptEdited: 0,
      removed: 0,
      released: 0,
      version: MATERIAL_LIBRARY_VERSION,
    });

    const second = await artiklar.post("/materials/library-import");
    expect(second.json()).toMatchObject({ created: 0, updated: 0, unchanged: MATERIAL_LIBRARY.length, keptEdited: 0 });
    expect(await auditActions("library_imported")).toHaveLength(1);

    // The list's facts in Swedish; the handelsdensitet is Nav's rule on top.
    const stainless = libraryEntry("1.4301");
    expect(await byNumber(artiklar, "1.4301")).toMatchObject({
      name: "X5CrNi18-10",
      category: "Rostfritt stål",
      kindOfMaterial: "Austenitiskt",
      physicalDensity: density4(stainless.physicalDensity),
      tradeDensity: "8.0000",
      source: "library",
      libraryId: stainless.id,
      editedFields: [],
      designations: stainless.designations,
    });
    // The search finds it by its designation too.
    expect((await artiklar.get("/materials?search=SS2333")).json().rows.map((r: { name: string }) => r.name)).toEqual(["X5CrNi18-10"]);
    expect(await byNumber(artiklar, "1.0038")).toMatchObject({ name: "S235JR", category: "Stål", kindOfMaterial: "Konstruktionsstål", tradeDensity: "7.8500" });
    const aw7075 = (await artiklar.get("/materials?search=EN%20AW-7075")).json().rows[0];
    expect(aw7075).toMatchObject({ name: "EN AW-7075", category: "Aluminium", tradeDensity: null });
  });

  it("never writes a field a user has changed; the others still follow the list", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    await artiklar.post("/materials/library-import");
    const s235 = await byNumber(artiklar, "1.0038");
    const stainless = await byNumber(artiklar, "1.4301");

    // The user's own figures: a new name and density for S235JR, the trade density cleared on 1.4301.
    const patched = await artiklar.patch(`/materials/${s235.id}`, { physicalDensity: 7.86, name: "S235JR+AR", tradeDensity: 7.85 });
    expect(patched.statusCode).toBe(200);
    // tradeDensity was already 7,85: not a change, not marked.
    expect(patched.json()).toMatchObject({ name: "S235JR+AR", physicalDensity: "7.8600", editedFields: ["name", "physicalDensity"] });
    expect((await artiklar.patch(`/materials/${stainless.id}`, { tradeDensity: null })).json().editedFields).toEqual(["tradeDensity"]);

    const again = await artiklar.post("/materials/library-import");
    expect(again.json()).toMatchObject({ created: 0, updated: 0, keptEdited: 2 });
    expect((await artiklar.get(`/materials/${s235.id}`)).json()).toMatchObject({ name: "S235JR+AR", physicalDensity: "7.8600", tradeDensity: "7.8500" });
    expect((await artiklar.get(`/materials/${stainless.id}`)).json()).toMatchObject({
      tradeDensity: null,
      physicalDensity: density4(libraryEntry("1.4301").physicalDensity),
    });
  });

  it("updates the fields a new list changes, except the edited ones (service with its own list)", async () => {
    const entry = ownEntry({ id: "11111111-2222-4333-8444-555555555555", physicalDensity: 7.8 });
    expect(await serviceWith([entry]).importLibrary(null)).toMatchObject({ created: 1 });
    const [row] = await db.select().from(materials).where(eq(materials.libraryId, entry.id));
    expect(row).toMatchObject({ kindOfMaterial: "Konstruktionsstål", tradeDensity: "7.8500", category: "Stål" });
    await serviceWith([entry]).update(row!.id, { standardCode: "SS 14 13 06" }, null);

    const next = { ...entry, physicalDensity: 7.85, standardCode: "EN 10025-2:2019", kind: "Maskinstål" };
    expect(await serviceWith([next]).importLibrary(null)).toMatchObject({ created: 0, updated: 1, unchanged: 0, keptEdited: 1 });
    const [after] = await db.select().from(materials).where(eq(materials.libraryId, entry.id));
    expect(after).toMatchObject({ physicalDensity: "7.8500", standardCode: "SS 14 13 06", kindOfMaterial: "Maskinstål", editedFields: ["standardCode"] });
  });

  it("an edit that commits while the import waits for the row is not overwritten (the import reads edited_fields under the lock)", async () => {
    const entry = ownEntry({
      id: "11111111-2222-4333-8444-666666666666",
      name: "EN AW-5754",
      category: "Aluminium",
      kind: "Al-Mg-legering",
      materialNumber: null,
      standardCode: "EN 573-3",
      physicalDensity: 2.66,
    });
    await serviceWith([entry]).importLibrary(null);
    const [row] = await db.select().from(materials).where(eq(materials.libraryId, entry.id));

    let release!: () => void;
    const mayCommit = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    // A user's PATCH in flight: holds the row, then marks the trade density as edited.
    const edit = db.transaction(async (tx) => {
      await tx.select().from(materials).where(eq(materials.id, row!.id)).for("update");
      locked();
      await mayCommit;
      await tx.update(materials).set({ tradeDensity: "2.6600", editedFields: ["tradeDensity"] }).where(eq(materials.id, row!.id));
    });
    await isLocked;
    const importing = serviceWith([{ ...entry, physicalDensity: 2.67 }]).importLibrary(null);
    for (let i = 0; ; i++) {
      const [waiting] = await db.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`
      );
      if (waiting!.n >= 1) break;
      if (i > 200) throw new Error("the import never waited for the row");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    release();
    await edit;
    // The rules would keep 2,70 as the trade density; it is the user's now.
    expect(await importing).toMatchObject({ updated: 1, keptEdited: 1 });
    const [after] = await db.select().from(materials).where(eq(materials.id, row!.id));
    expect(after).toMatchObject({ physicalDensity: "2.6700", tradeDensity: "2.6600" });
  });

  it("rows from FreeCAD's library the list does not have: removed when unused and unchanged, otherwise made own materials", async () => {
    const kept = ownEntry({ id: "11111111-2222-4333-8444-000000000001", name: "S355J2", materialNumber: "1.0577" });
    // As 0244 left them: FreeCAD's names, categories and kinds under library_id.
    const freecadRow = (name: string, n: number, patch: Partial<typeof materials.$inferInsert> = {}) => ({
      name,
      category: "Metal/Steel",
      kindOfMaterial: "Mild steel",
      physicalDensity: "7.8000",
      libraryId: `11111111-2222-4333-8444-00000000010${n}`,
      ...patch,
    });
    await db.insert(materials).values([
      freecadRow("S355J2G3", 0, { libraryId: kept.id }),
      freecadRow("Concrete", 1, { category: "Aggregate", kindOfMaterial: null }),
      freecadRow("Steel-Generic", 2, { active: false }),
      freecadRow("St 37-2K", 3, { name: "St 37-2K (vår)", editedFields: ["name"] }),
      freecadRow("St E 255", 4),
      freecadRow("Copper-647", 5, { category: "Metal/Copper" }),
    ]);
    const byName = async (name: string) => (await db.select().from(materials).where(eq(materials.name, name)))[0]!;
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const used = await byName("St E 255");
    expect((await artiklar.post("/articles", { name: "Plåt", type: "purchased", materialId: used.id })).statusCode).toBe(201);
    const trader = await supplier("5004", "Exempel Metall AB");
    const supplied = await byName("Copper-647");
    expect((await artiklar.put(`/materials/${supplied.id}/suppliers/${trader.id}`, { tradeDensity: 8.9 })).statusCode).toBe(200);

    expect(await serviceWith([kept]).importLibrary(null)).toEqual({
      materials: 1,
      created: 0,
      updated: 1,
      unchanged: 0,
      keptEdited: 0,
      removed: 2,
      released: 3,
      version: MATERIAL_LIBRARY_VERSION,
    });
    // The taken-over card follows the list; the unused, unchanged ones are gone.
    expect(await byName("S355J2")).toMatchObject({ libraryId: kept.id, category: "Stål", kindOfMaterial: "Konstruktionsstål", physicalDensity: "7.8500" });
    expect((await db.select().from(materials)).map((m) => m.name).sort()).toEqual(["Copper-647", "S355J2", "St 37-2K (vår)", "St E 255"]);
    // Changed, used by an article or with a supplier's density: own materials now, nothing else touched.
    for (const name of ["Copper-647", "St 37-2K (vår)", "St E 255"]) {
      expect(await byName(name), name).toMatchObject({ libraryId: null, editedFields: [], kindOfMaterial: null, physicalDensity: "7.8000" });
    }
    expect((await artiklar.get(`/materials/${supplied.id}`)).json()).toMatchObject({ source: "own", supplierDensities: [{ tradeDensity: "8.9000" }] });
    const [logged] = await auditActions("library_imported");
    expect(logged!.detail).toMatchObject({ updated: 1, removed: ["Concrete", "Steel-Generic"], released: ["Copper-647", "St 37-2K (vår)", "St E 255"] });

    // Done once: the next run has nothing left to clear.
    expect(await serviceWith([kept]).importLibrary(null)).toMatchObject({ unchanged: 1, removed: 0, released: 0 });
  });
});

describe("Återställ (Navs materiallista)", () => {
  it("gives the listed fields the list's value back and lifts their mark; the import follows the list again", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    await artiklar.post("/materials/library-import");
    const entry = libraryEntry("1.0038");
    const s235 = await byNumber(artiklar, "1.0038");
    await artiklar.patch(`/materials/${s235.id}`, { name: "S235JR+AR", physicalDensity: 7.86, tradeDensity: 7.9 });
    const detail = (await artiklar.get(`/materials/${s235.id}`)).json();
    expect(detail.editedFields).toEqual(["name", "physicalDensity", "tradeDensity"]);
    // The list's values beside the user's: densities as the column writes them, the rules' handelsdensitet.
    expect(detail.libraryValues).toMatchObject({
      name: "S235JR",
      materialNumber: "1.0038",
      category: "Stål",
      physicalDensity: density4(entry.physicalDensity),
      tradeDensity: "7.8500",
      designations: entry.designations,
    });

    const reset = await artiklar.post(`/materials/${s235.id}/library-reset`, { fields: ["name", "physicalDensity"] });
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toMatchObject({ name: "S235JR", physicalDensity: density4(entry.physicalDensity), tradeDensity: "7.9000", editedFields: ["tradeDensity"] });
    const logged = await auditActions("library_reset");
    expect(logged).toHaveLength(1);
    expect(logged[0]!.detail).toEqual({
      fields: ["name", "physicalDensity"],
      before: { name: "S235JR+AR", physicalDensity: "7.8600" },
      after: { name: "S235JR", physicalDensity: density4(entry.physicalDensity) },
    });

    // Only the trade density is still the user's.
    expect((await artiklar.post("/materials/library-import")).json()).toMatchObject({ created: 0, updated: 0, keptEdited: 1 });
    // A field that already is the list's: nothing written, nothing logged.
    expect((await artiklar.post(`/materials/${s235.id}/library-reset`, { fields: ["name"] })).statusCode).toBe(200);
    expect(await auditActions("library_reset")).toHaveLength(1);
    // The last one: back to the rules' 7,85, no marks left.
    expect((await artiklar.post(`/materials/${s235.id}/library-reset`, { fields: ["tradeDensity"] })).json()).toMatchObject({
      tradeDensity: "7.8500",
      editedFields: [],
    });
  });

  it("refuses an own material (400), a bad field list (400), an unknown material (404) and Inköp (403)", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    await artiklar.post("/materials/library-import");
    const s235 = await byNumber(artiklar, "1.0038");
    const own = (await artiklar.post("/materials", { name: "Eget stål", physicalDensity: 7.85 })).json();
    expect(own).toMatchObject({ source: "own", libraryId: null, libraryValues: null });
    const ownReset = await artiklar.post(`/materials/${own.id}/library-reset`, { fields: ["name"] });
    expect(ownReset.statusCode).toBe(400);
    expect(ownReset.json().code).toBe("material-not-in-library");
    for (const fields of [[], ["name", "name"], ["kindOfMaterial"]]) {
      expect((await artiklar.post(`/materials/${s235.id}/library-reset`, { fields })).statusCode).toBe(400);
    }
    expect((await artiklar.post(`/materials/${crypto.randomUUID()}/library-reset`, { fields: ["name"] })).statusCode).toBe(404);
    const inkop = api(await cookieWith(["inkop"], "Inkop"));
    expect((await inkop.post(`/materials/${s235.id}/library-reset`, { fields: ["tradeDensity"] })).statusCode).toBe(403);
  });

  it("a material whose entry the list no longer has: no list values, 409 (service with its own list)", async () => {
    const entry = ownEntry({ id: "11111111-2222-4333-8444-777777777777", name: "S355J2", materialNumber: "1.0577" });
    await serviceWith([entry]).importLibrary(null);
    const [row] = await db.select().from(materials).where(eq(materials.libraryId, entry.id));
    expect((await serviceWith([entry]).get(row!.id)).libraryValues).toMatchObject({ name: "S355J2", tradeDensity: "7.8500" });
    const withoutEntry = serviceWith([]);
    expect((await withoutEntry.get(row!.id)).libraryValues).toBeNull();
    await expect(withoutEntry.resetToLibrary(row!.id, parsed(resetMaterialLibrarySchema, { fields: ["name"] }), null)).rejects.toThrow(
      MaterialLibraryEntryMissingError
    );
  });
});

describe("the register", () => {
  it("own materials: create, list (search, category, source, sort, inactive), edit without edited fields, delete admin only", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const admin = api(await adminCookie());
    await artiklar.post("/materials/library-import");

    const created = await artiklar.post("/materials", { name: "Slitplåt 450", materialNumber: "1.8714", category: "Slitstål", physicalDensity: 7.85, tradeDensity: 7.85 });
    expect(created.statusCode).toBe(201);
    const own = created.json();
    expect(own).toMatchObject({ source: "own", libraryId: null, physicalDensity: "7.8500", supplierDensities: [], editedFields: [] });
    expect((await artiklar.patch(`/materials/${own.id}`, { physicalDensity: 7.86 })).json()).toMatchObject({ physicalDensity: "7.8600", editedFields: [] });

    const ownOnly = (await artiklar.get("/materials?source=own")).json();
    expect(ownOnly).toMatchObject({ total: 1, rows: [{ name: "Slitplåt 450" }] });
    expect((await artiklar.get("/materials?search=slitplåt")).json().total).toBe(1);
    expect((await artiklar.get("/materials?source=library&limit=1")).json().total).toBe(MATERIAL_LIBRARY.length);
    const steel = (await artiklar.get("/materials?category=St%C3%A5l&limit=1000")).json();
    expect(steel.total).toBe(MATERIAL_LIBRARY.filter((m) => m.category === "Stål").length);
    expect(steel.rows.every((r: { category: string }) => r.category === "Stål")).toBe(true);
    const heaviest = (await artiklar.get("/materials?sort=-physicalDensity&limit=1")).json().rows[0];
    expect(Number(heaviest.physicalDensity)).toBe(Math.max(...MATERIAL_LIBRARY.map((m) => m.physicalDensity)));
    expect((await artiklar.get("/materials?sort=bogus")).statusCode).toBe(400);

    await artiklar.patch(`/materials/${own.id}`, { active: false });
    expect((await artiklar.get("/materials?source=own")).json().total).toBe(0);
    expect((await artiklar.get("/materials?source=own&includeInactive=true")).json().total).toBe(1);

    expect((await artiklar.delete(`/materials/${own.id}`)).statusCode).toBe(403);
    expect((await admin.delete(`/materials/${own.id}`)).statusCode).toBe(204);
    expect((await artiklar.get(`/materials/${own.id}`)).json()).toMatchObject({ code: "material-not-found" });
    expect(await auditActions("deleted")).toHaveLength(1);
  });

  it("validates the densities: positive, at most numeric(8,4), blank is a 400, null clears", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    for (const physicalDensity of [0, -1, "", 10_000, 0.00001]) {
      const res = await artiklar.post("/materials", { name: "X", physicalDensity });
      expect(res.statusCode, String(physicalDensity)).toBe(400);
    }
    expect((await artiklar.post("/materials", { physicalDensity: 7.85 })).statusCode).toBe(400);
    const created = (await artiklar.post("/materials", { name: "Mässing", physicalDensity: "8,5".replace(",", "."), tradeDensity: 8.5 })).json();
    expect((await artiklar.patch(`/materials/${created.id}`, { tradeDensity: null })).json().tradeDensity).toBeNull();
    expect((await artiklar.patch(`/materials/${created.id}`, {})).statusCode).toBe(400);
    expect((await artiklar.patch(`/materials/${crypto.randomUUID()}`, { name: "Y" })).json()).toMatchObject({ code: "material-not-found" });
  });

  it("office users read; only Artiklar writes the register", async () => {
    const inkop = api(await cookieWith(["inkop"], "Inkop"));
    expect((await inkop.get("/materials")).statusCode).toBe(200);
    expect((await inkop.post("/materials", { name: "X" })).statusCode).toBe(403);
    expect((await inkop.post("/materials/library-import")).statusCode).toBe(403);
  });
});

describe("Andra beteckningar", () => {
  it("an own material keeps its list in order; the search finds it by any designation; duplicates and blanks are refused", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const created = await artiklar.post("/materials", {
      name: "Rostfritt 18-8",
      materialNumber: "9.4301",
      designations: [
        { standard: " AISI ", designation: "304" },
        { standard: "SS", designation: "2333" },
      ],
    });
    expect(created.statusCode).toBe(201);
    const own = created.json();
    expect(own).toMatchObject({ designations: [{ standard: "AISI", designation: "304" }, { standard: "SS", designation: "2333" }], editedFields: [] });
    const createdLog = (await auditActions("created")).filter((row) => row.entityType === "material");
    expect(createdLog[0]!.detail).toMatchObject({ designations: [{ standard: "AISI", designation: "304" }, { standard: "SS", designation: "2333" }] });

    for (const search of ["2333", "SS 2333", "ss2333", "aisi 304"]) {
      expect((await artiklar.get(`/materials?search=${encodeURIComponent(search)}`)).json().rows.map((r: { id: string }) => r.id), search).toEqual([own.id]);
    }
    expect((await artiklar.get("/materials?search=316")).json().total).toBe(0);

    // The order is the user's; a new order is a change.
    const reordered = await artiklar.patch(`/materials/${own.id}`, {
      designations: [
        { standard: "SS", designation: "2333" },
        { standard: "AISI", designation: "304" },
      ],
    });
    expect(reordered.json().designations.map((d: { standard: string }) => d.standard)).toEqual(["SS", "AISI"]);
    const materialUpdates = async () => (await auditActions("updated")).filter((row) => row.entityType === "material");
    const updated = await materialUpdates();
    expect(updated).toHaveLength(1);
    expect(updated[0]!.detail).toMatchObject({ after: { designations: [{ standard: "SS" }, { standard: "AISI" }] } });
    // The same list again: nothing written, nothing logged.
    await artiklar.patch(`/materials/${own.id}`, { designations: reordered.json().designations });
    expect(await materialUpdates()).toHaveLength(1);

    const refused = [
      [{ standard: "SS", designation: "2333" }, { standard: "ss", designation: " 2333" }],
      [{ standard: "", designation: "2333" }],
      [{ standard: "SS", designation: "  " }],
      [{ standard: "SS", designation: "x".repeat(51) }],
      Array.from({ length: 21 }, (_, i) => ({ standard: "SS", designation: String(1000 + i) })),
    ];
    for (const designations of refused) {
      const res = await artiklar.patch(`/materials/${own.id}`, { designations });
      expect(res.statusCode, JSON.stringify(designations).slice(0, 80)).toBe(400);
    }
    const duplicate = await artiklar.patch(`/materials/${own.id}`, { designations: refused[0] });
    expect(JSON.stringify(duplicate.json())).toContain("SS 2333 står två gånger.");
    // An empty list clears it.
    expect((await artiklar.patch(`/materials/${own.id}`, { designations: [] })).json().designations).toEqual([]);
  });

  it("Hämta Navs materiallista writes the list's designations, follows a new list and keeps one the user changed; Återställ writes it back (service with its own list)", async () => {
    const first = ownEntry({
      id: "11111111-2222-4333-8444-888888888888",
      name: "X5CrNi18-10",
      category: "Rostfritt stål",
      kind: "Austenitiskt",
      materialNumber: "1.4301",
      standardCode: "EN 10088-2",
      physicalDensity: 7.9,
      designations: [{ standard: "AISI", designation: "304" }],
    });
    const second = { ...first, designations: [{ standard: "SS", designation: "2333" }, { standard: "AISI", designation: "304" }] };

    expect(await serviceWith([first]).importLibrary(null)).toMatchObject({ created: 1 });
    const [row] = await db.select().from(materials).where(eq(materials.libraryId, first.id));
    expect(row!.designations).toEqual(first.designations);
    expect(await serviceWith([first]).importLibrary(null)).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    // A longer list in a new Nav version reaches a list nobody changed.
    expect(await serviceWith([second]).importLibrary(null)).toMatchObject({ updated: 1 });
    expect((await serviceWith([second]).get(row!.id)).designations).toEqual(second.designations);

    // The user's own list wins from then on.
    const own = [{ standard: "SS", designation: "2333" }, { standard: "UNS", designation: "S30400" }];
    expect((await serviceWith([second]).update(row!.id, { designations: own }, null)).editedFields).toEqual(["designations"]);
    expect(await serviceWith([first]).importLibrary(null)).toMatchObject({ updated: 0, keptEdited: 1 });
    const detail = await serviceWith([first]).get(row!.id);
    expect(detail.designations).toEqual(own);
    expect(detail.libraryValues?.designations).toEqual(first.designations);

    const reset = await serviceWith([first]).resetToLibrary(row!.id, parsed(resetMaterialLibrarySchema, { fields: ["designations"] }), null);
    expect(reset).toMatchObject({ designations: first.designations, editedFields: [] });
    expect((await auditActions("library_reset"))[0]!.detail).toEqual({
      fields: ["designations"],
      before: { designations: own },
      after: { designations: first.designations },
    });
  });
});

describe("leverantörens handelsdensitet and the lookup", () => {
  it("leverantör + material → material → fysisk; Inköp and Artiklar set it, Försäljning may not", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const inkop = api(await cookieWith(["inkop"], "Inkop"));
    const forsaljning = api(await cookieWith(["forsaljning"], "Saljare"));
    const steelTrader = await supplier("5001", "Exempel Stål AB");
    const otherTrader = await supplier("5002", "Annan Metall AB");
    const material = (await artiklar.post("/materials", { name: "X5CrNi18-10", materialNumber: "1.4301", physicalDensity: 7.9, tradeDensity: 8 })).json();

    expect((await forsaljning.put(`/materials/${material.id}/suppliers/${steelTrader.id}`, { tradeDensity: 7.93 })).statusCode).toBe(403);
    const set = await inkop.put(`/materials/${material.id}/suppliers/${steelTrader.id}`, { tradeDensity: 7.93 });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({ supplierCount: 1, supplierDensities: [{ supplierId: steelTrader.id, supplierNumber: "5001", supplierName: "Exempel Stål AB", tradeDensity: "7.9300" }] });
    // Same figure again: nothing to log.
    await artiklar.put(`/materials/${material.id}/suppliers/${steelTrader.id}`, { tradeDensity: "7.9300" });
    expect(await auditActions("supplier_density_set")).toHaveLength(1);

    const density = async (query: string) => (await forsaljning.get(`/materials/${material.id}/density?${query}`)).json();
    expect(await density(`kind=trade&supplierId=${steelTrader.id}`)).toEqual({ kind: "trade", density: "7.9300", origin: "supplier" });
    expect(await density(`kind=trade&supplierId=${otherTrader.id}`)).toEqual({ kind: "trade", density: "8.0000", origin: "material" });
    expect(await density("kind=trade")).toEqual({ kind: "trade", density: "8.0000", origin: "material" });
    expect(await density(`kind=physical&supplierId=${steelTrader.id}`)).toEqual({ kind: "physical", density: "7.9000", origin: "physical" });
    await artiklar.patch(`/materials/${material.id}`, { tradeDensity: null });
    expect(await density("kind=trade")).toEqual({ kind: "trade", density: "7.9000", origin: "physical" });
    await artiklar.patch(`/materials/${material.id}`, { physicalDensity: null });
    expect(await density("kind=trade")).toEqual({ kind: "trade", density: null, origin: null });
    expect((await forsaljning.get(`/materials/${material.id}/density?kind=heavy`)).statusCode).toBe(400);

    expect((await inkop.put(`/materials/${material.id}/suppliers/${crypto.randomUUID()}`, { tradeDensity: 8 })).json()).toMatchObject({ code: "supplier-not-found" });
    expect((await inkop.put(`/materials/${crypto.randomUUID()}/suppliers/${steelTrader.id}`, { tradeDensity: 8 })).json()).toMatchObject({ code: "material-not-found" });
    expect((await inkop.put(`/materials/${material.id}/suppliers/${steelTrader.id}`, { tradeDensity: 0 })).statusCode).toBe(400);

    const removed = await inkop.delete(`/materials/${material.id}/suppliers/${steelTrader.id}`);
    expect(removed.json()).toMatchObject({ supplierCount: 0, supplierDensities: [] });
    expect((await inkop.delete(`/materials/${material.id}/suppliers/${steelTrader.id}`)).json()).toMatchObject({ code: "material-supplier-density-not-found" });
    expect(await auditActions("supplier_density_removed")).toHaveLength(1);
  });

  it("deleting the material or the supplier takes the supplier's figure with it", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const admin = api(await adminCookie());
    const trader = await supplier("5003", "Exempel Plåt AB");
    const material = (await artiklar.post("/materials", { name: "DC01", physicalDensity: 7.85 })).json();
    await artiklar.put(`/materials/${material.id}/suppliers/${trader.id}`, { tradeDensity: 7.85 });
    await db.delete(suppliers).where(eq(suppliers.id, trader.id));
    expect((await artiklar.get(`/materials/${material.id}`)).json().supplierDensities).toEqual([]);
    expect((await admin.delete(`/materials/${material.id}`)).statusCode).toBe(204);
  });
});

describe("Vikt per meter on the article", () => {
  it("stored as kg/m, cleared with null, copied by Kopiera från → Information", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const created = await artiklar.post("/articles", { name: "HEA 200", type: "purchased", weightPerMeter: 42.3 });
    expect(created.statusCode).toBe(201);
    const hea = created.json();
    expect((await artiklar.get(`/articles/${hea.id}`)).json().weightPerMeter).toBe("42.3000");
    expect((await artiklar.post("/articles", { name: "Fel", type: "purchased", weightPerMeter: "" })).statusCode).toBe(400);

    const copy = await artiklar.post("/articles", { name: "HEA 200 kapad", type: "purchased", copyFrom: { articleId: hea.id, parts: ["information"] } });
    expect(copy.statusCode).toBe(201);
    expect((await artiklar.get(`/articles/${copy.json().id}`)).json().weightPerMeter).toBe("42.3000");

    expect((await artiklar.patch(`/articles/${hea.id}`, { weightPerMeter: null })).statusCode).toBe(200);
    expect((await artiklar.get(`/articles/${hea.id}`)).json().weightPerMeter).toBeNull();
  });
});

describe("Material och form på artikeln", () => {
  async function steel(client: ReturnType<typeof api>, name = "S235JR") {
    const res = await client.post("/materials", { name, materialNumber: "1.0038", physicalDensity: 7.8, tradeDensity: 7.85 });
    expect(res.statusCode).toBe(201);
    return res.json();
  }

  it("stores the material and the form, reads them back with the material's name, copies them, null clears", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const material = await steel(artiklar);
    const profile = { shape: "round_tube", outerDiameter: 60.3, wall: 3.2, length: 6000 };
    const created = await artiklar.post("/articles", { name: "Rör 60,3 × 3,2", type: "purchased", materialId: material.id, profile });
    expect(created.statusCode).toBe(201);
    const tube = (await artiklar.get(`/articles/${created.json().id}`)).json();
    expect(tube).toMatchObject({ materialId: material.id, materialName: "S235JR", materialNumber: "1.0038", profile });

    // The form's own dimensions only; blanks are dropped from the stored object.
    const patched = await artiklar.patch(`/articles/${tube.id}`, {
      profile: { shape: "rect_tube", width: 50, height: 30, wall: 3, outerRadius: null, innerRadius: null, length: null, diameter: 9 },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().profile).toEqual({ shape: "rect_tube", width: 50, height: 30, wall: 3 });

    // Dimensions that are no cross section, an unknown form, a blank dimension.
    for (const bad of [
      { shape: "round_tube", outerDiameter: 20, wall: 11 },
      { shape: "cone", diameter: 10 },
      { shape: "sheet", thickness: "", width: 1000 },
      { shape: "sheet", width: 1000 },
    ]) {
      const res = await artiklar.patch(`/articles/${tube.id}`, { profile: bad });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe("validation-failed");
    }

    const copy = await artiklar.post("/articles", { name: "Rör kapat", type: "purchased", copyFrom: { articleId: tube.id, parts: ["information"] } });
    expect(copy.statusCode).toBe(201);
    expect((await artiklar.get(`/articles/${copy.json().id}`)).json()).toMatchObject({
      materialId: material.id,
      profile: { shape: "rect_tube", width: 50, height: 30, wall: 3 },
    });

    expect((await artiklar.patch(`/articles/${tube.id}`, { materialId: null, profile: null })).statusCode).toBe(200);
    expect((await artiklar.get(`/articles/${tube.id}`)).json()).toMatchObject({ materialId: null, materialName: null, profile: null });
  });

  it("a chosen material must exist and be active; one deactivated after it was chosen may stay", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const material = await steel(artiklar);
    const unknown = await artiklar.post("/articles", { name: "X", type: "purchased", materialId: crypto.randomUUID() });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().code).toBe("invalid-reference");

    const plate = (await artiklar.post("/articles", { name: "Plåt 2 mm", type: "purchased", materialId: material.id })).json();
    expect((await artiklar.patch(`/materials/${material.id}`, { active: false })).statusCode).toBe(200);
    // Kept: the same id again and other fields save.
    expect((await artiklar.patch(`/articles/${plate.id}`, { materialId: material.id, name: "Plåt 2,0 mm" })).statusCode).toBe(200);

    const inactive = await artiklar.post("/articles", { name: "Y", type: "purchased", materialId: material.id });
    expect(inactive.statusCode).toBe(400);
    expect(inactive.json().code).toBe("article-material-inactive");
    const other = (await artiklar.post("/articles", { name: "Z", type: "purchased" })).json();
    const chosen = await artiklar.patch(`/articles/${other.id}`, { materialId: material.id });
    expect(chosen.statusCode).toBe(400);
    expect(chosen.json().code).toBe("article-material-inactive");
  });

  it("deleting a material articles are made of: 409 with the count, moved to a replacement in the same transaction", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const admin = api(await adminCookie());
    const old = await steel(artiklar, "S235JR");
    const replacement = await steel(artiklar, "S355J2");
    const a = (await artiklar.post("/articles", { name: "A", type: "purchased", materialId: old.id })).json();
    const b = (await artiklar.post("/articles", { name: "B", type: "purchased", materialId: old.id })).json();
    expect((await artiklar.get(`/materials/${old.id}`)).json().articleCount).toBe(2);
    expect((await artiklar.get("/materials?search=S235")).json().rows[0].articleCount).toBe(2);

    const inUse = await admin.delete(`/materials/${old.id}`);
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json()).toMatchObject({ code: "material-in-use", articleCount: 2 });
    expect((await admin.delete(`/materials/${old.id}`, { replacementId: old.id })).json().code).toBe("material-replacement-invalid");
    const gone = await admin.delete(`/materials/${old.id}`, { replacementId: crypto.randomUUID() });
    expect(gone.statusCode).toBe(400);
    expect(gone.json().code).toBe("material-replacement-invalid");
    expect((await admin.delete(`/materials/${old.id}`, { replacementId: "nej" })).statusCode).toBe(400);
    // Artiklar may not delete at all (admin, as every register).
    expect((await artiklar.delete(`/materials/${old.id}`, { replacementId: replacement.id })).statusCode).toBe(403);

    expect((await admin.delete(`/materials/${old.id}`, { replacementId: replacement.id })).statusCode).toBe(204);
    for (const article of [a, b]) expect((await artiklar.get(`/articles/${article.id}`)).json().materialId).toBe(replacement.id);
    expect((await artiklar.get(`/materials/${replacement.id}`)).json().articleCount).toBe(2);
    const [deleted] = await auditActions("deleted");
    expect(deleted!.detail).toMatchObject({ replacement: "S355J2", movedArticles: 2 });

    // Unused: no replacement needed.
    expect((await admin.delete(`/materials/${(await steel(artiklar, "DC01")).id}`)).statusCode).toBe(204);
  });

  it("an article given the material while the delete holds it fails as an unknown material, never a 500", async () => {
    const artiklar = api(await cookieWith(["artiklar"], "Artiklar"));
    const material = await steel(artiklar);
    const article = (await artiklar.post("/articles", { name: "Plåt", type: "purchased" })).json();
    // Hold the delete's lock: the material row FOR UPDATE in an open transaction.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));
    const holder = db.transaction(async (tx) => {
      await tx.select().from(materials).where(eq(materials.id, material.id)).for("update");
      locked();
      await held;
      await tx.delete(materials).where(eq(materials.id, material.id));
    });
    await lockTaken;
    const patch = artiklar.patch(`/articles/${article.id}`, { materialId: material.id });
    // The PATCH's check read the row (a plain select does not wait); its
    // UPDATE's FK check waits for the lock. Let it start waiting, then commit
    // the delete.
    for (let i = 0; i < 100; i++) {
      const [row] = await db.execute<{ n: number }>(
        sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()`
      );
      if (Number(row!.n) > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    release();
    await holder;
    const res = await patch;
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("invalid-reference");
  });
});
