"use client";

import { useEffect, useState } from "react";
import { Table } from "../ui/Table";
import { ListExportLink, ListFilterSelect, ListToolbar, useListNavigation } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { DateInput } from "../ui/DateInput";
import { Field } from "../ui/Field";
import { apiFetch } from "../../lib/api";
import { AUDIT_ENTITY_TYPE_LABELS, auditActionLabel, auditEntityTypeLabel, type AdminUser, type AuditLogEntry, type Paged } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import { HelpLink } from "../ui/HelpLink";
import { AuditDetail } from "./AuditDetail";
import { formatStockholmDateTime } from "../../lib/date";

// Date-range filter — two DateInputs bound to the ?from=&to=
// query params (same useListNavigation the URL-driven list pages already
// use for search/filter/page), rather than ListFilterSelect (that's a
// dropdown, not a range).
function DateRangeFilter() {
  const { params, setFilter } = useListNavigation();
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
      <Field label="Från" htmlFor="auditFrom">
        <DateInput
          id="auditFrom"
          size="sm"
          live={false}
          value={params.get("from") ?? ""}
          onValueChange={(value) => setFilter("from", value || null)}
        />
      </Field>
      <Field label="Till" htmlFor="auditTo">
        <DateInput
          id="auditTo"
          size="sm"
          live={false}
          value={params.get("to") ?? ""}
          onValueChange={(value) => setFilter("to", value || null)}
        />
      </Field>
    </div>
  );
}

// Bound to ?userId= the same way — a select, but the options come from a
// client-side fetch of the user register rather than a fixed enum.
// includeDeleted=true so a soft-deleted user (whose audit rows still
// resolve a name, see audit.repository.ts) can still be filtered on.
function UserFilter() {
  const { params, setFilter } = useListNavigation();
  const [users, setUsers] = useState<AdminUser[]>([]);

  useEffect(() => {
    apiFetch<AdminUser[]>("/api/v1/auth/users?includeDeleted=true")
      .then(setUsers)
      .catch(() => {});
  }, []);

  return (
    <ListFilterSelect
      param="userId"
      allLabel="Alla användare"
      ariaLabel="Filtrera på användare"
      options={users.map((u) => ({ value: u.id, label: u.name }))}
    />
  );
}

export function AuditLogPageClient({ log, source, pageSize }: { log: Paged<AuditLogEntry>; source: string; pageSize: number }) {
  const list = useListRows(log, source);
  const sort = useListSort();
  const view = useListColumns([
    { key: "createdAt", label: "Tid", width: "140px", sortKey: "createdAt" },
    { key: "userName", label: "Användare", width: "160px", sortKey: "userName" },
    { key: "entityType", label: "Typ", width: "160px", sortKey: "entityType" },
    { key: "entityId", label: "Id", width: "150px", sortKey: "entityId" },
    { key: "action", label: "Händelse", width: "160px", sortKey: "action" },
    { key: "detail", label: "Detalj", width: "1fr" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Händelselogg</div>
          <div className={shellStyles.meta}>{log.total.toLocaleString("sv-SE")} händelser</div>
        </div>
        <HelpLink chapter="system" anchor="handelselogg" label="Hjälp om händelseloggen" />
      </div>

      <ListToolbar placeholder="Sök på id eller händelse…">
        <ListFilterSelect
          param="entityType"
          allLabel="Alla typer"
          ariaLabel="Filtrera på typ"
          options={Object.entries(AUDIT_ENTITY_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <UserFilter />
        <DateRangeFilter />
        <ListExportLink endpoint="/api/v1/audit-log/csv" />
        {view.chooser}
      </ListToolbar>

      <Table<AuditLogEntry>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText="Inga händelser matchar sökningen"
        renderCell={(entry, key) => {
          switch (key) {
            case "createdAt":
              return formatStockholmDateTime(entry.createdAt);
            case "userName":
              return entry.userName ?? "System";
            case "entityType":
              return auditEntityTypeLabel(entry.entityType);
            case "entityId":
              return entry.entityId ?? "–";
            case "action":
              return auditActionLabel(entry.action);
            case "detail":
              return <AuditDetail detail={entry.detail} />;
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />
    </>
  );
}
