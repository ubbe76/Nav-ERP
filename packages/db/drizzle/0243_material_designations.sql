-- Andra beteckningar (2026-12-03): the material's names in other countries'
-- standards (AISI 304, SS 2333, UNS S30400 for X5CrNi18-10) as a jsonb list of
-- { standard, designation }, validated by materialDesignationsSchema in
-- @navet/shared. Nav's starting set comes with the next Hämta från FreeCAD.
ALTER TABLE "materials" ADD COLUMN "designations" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "materials" ADD CONSTRAINT "materials_designations_array" CHECK (jsonb_typeof("materials"."designations") = 'array');