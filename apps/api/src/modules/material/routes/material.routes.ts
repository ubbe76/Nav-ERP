import type { FastifyInstance } from "fastify";
import {
  createMaterialSchema,
  deleteMaterialSchema,
  listMaterialsQuerySchema,
  materialDensityQuerySchema,
  supplierDensitySchema,
  updateMaterialSchema,
} from "@navet/shared";
import { requireRole } from "../../auth/middleware/auth.middleware.js";
import { MATERIAL_SUPPLIER_DENSITY_WRITE } from "../../auth/middleware/access-rules.js";
import { errorBody } from "../../system/service/error-body.js";
import {
  MaterialInUseError,
  MaterialNotFoundError,
  MaterialReplacementInvalidError,
  MaterialSupplierDensityNotFoundError,
  SupplierNotFoundError,
  type MaterialService,
} from "../service/material.service.js";

// Material och densitet (2026-12-02). Registered with registerModule({ read:
// office, write: artiklar }) in app.ts; the supplier's handelsdensitet also
// takes Inköp (MATERIAL_SUPPLIER_DENSITY_WRITE) and deleting a material is
// admin, as on every register.

type Reply = { code: (n: number) => { send: (b: unknown) => unknown } };

export async function materialRoutes(app: FastifyInstance, opts: { service: MaterialService }) {
  const { service } = opts;

  function materialError(err: unknown, reply: Reply) {
    if (err instanceof MaterialNotFoundError || err instanceof SupplierNotFoundError || err instanceof MaterialSupplierDensityNotFoundError) {
      return reply.code(404).send(errorBody(err));
    }
    // The 409 carries the count so the web can say how many articles move.
    if (err instanceof MaterialInUseError) return reply.code(409).send({ ...errorBody(err), articleCount: err.articleCount });
    if (err instanceof MaterialReplacementInvalidError) return reply.code(400).send(errorBody(err));
    throw err;
  }

  app.get("/materials", async (req) => service.list(listMaterialsQuerySchema.parse(req.query)));

  // Hämta från FreeCAD: the bundled cards, upserted on their UUID.
  app.post("/materials/freecad-import", async (req) => service.importFreecad(req.user?.id ?? null));

  app.get<{ Params: { id: string } }>("/materials/:id", async (req, reply) => {
    try {
      return await service.get(req.params.id);
    } catch (err) {
      return materialError(err, reply);
    }
  });

  app.post("/materials", async (req, reply) => {
    const input = createMaterialSchema.parse(req.body);
    return reply.code(201).send(await service.create(input, req.user?.id ?? null));
  });

  app.patch<{ Params: { id: string } }>("/materials/:id", async (req, reply) => {
    const input = updateMaterialSchema.parse(req.body);
    try {
      return await service.update(req.params.id, input, req.user?.id ?? null);
    } catch (err) {
      return materialError(err, reply);
    }
  });

  // Body { replacementId } once articles are made of the material (409
  // material-in-use with articleCount without it).
  app.delete<{ Params: { id: string } }>("/materials/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const input = deleteMaterialSchema.parse(req.body ?? {});
    try {
      await service.remove(req.params.id, input.replacementId ?? null, req.user?.id ?? null);
      return reply.code(204).send();
    } catch (err) {
      return materialError(err, reply);
    }
  });

  // Uppslagsordningen: ?kind=trade&supplierId= → leverantörens, materialets
  // handelsdensitet, fysisk densitet; ?kind=physical → fysisk densitet.
  app.get<{ Params: { id: string } }>("/materials/:id/density", async (req, reply) => {
    const query = materialDensityQuerySchema.parse(req.query);
    try {
      return await service.density(req.params.id, query);
    } catch (err) {
      return materialError(err, reply);
    }
  });

  app.put<{ Params: { id: string; supplierId: string } }>(
    "/materials/:id/suppliers/:supplierId",
    { config: { access: MATERIAL_SUPPLIER_DENSITY_WRITE } },
    async (req, reply) => {
      const input = supplierDensitySchema.parse(req.body);
      try {
        return await service.setSupplierDensity(req.params.id, req.params.supplierId, input.tradeDensity, req.user?.id ?? null);
      } catch (err) {
        return materialError(err, reply);
      }
    }
  );

  app.delete<{ Params: { id: string; supplierId: string } }>(
    "/materials/:id/suppliers/:supplierId",
    { config: { access: MATERIAL_SUPPLIER_DENSITY_WRITE } },
    async (req, reply) => {
      try {
        return await service.removeSupplierDensity(req.params.id, req.params.supplierId, req.user?.id ?? null);
      } catch (err) {
        return materialError(err, reply);
      }
    }
  );
}
