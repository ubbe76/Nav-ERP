-- Navs materiallista (2026-12-03): Nav's own Swedish material list replaces
-- FreeCAD's material library. The import's upsert key keeps its values — the
-- list reuses a FreeCAD card's UUID for each material it took over, so those
-- rows follow the list — under a name that says what it is now. Rows whose
-- card the list does not take over are removed or made own materials by the
-- next Hämta Navs materiallista (material.repository.ts importLibrary).
ALTER TABLE "materials" RENAME COLUMN "freecad_uuid" TO "library_id";--> statement-breakpoint
ALTER TABLE "materials" RENAME CONSTRAINT "materials_freecad_uuid_unique" TO "materials_library_id_unique";
