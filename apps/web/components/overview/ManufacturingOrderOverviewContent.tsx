"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Lock } from "lucide-react";
import { StatusPill } from "../ui/StatusPill";
import { FormError, FormNotice } from "../ui/Form";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { outlookDate } from "../../lib/deliveryOutlook";
import { formatQuantity } from "../../lib/format";
import {
  DEFAULT_OPEN_DEPTH,
  buildMoOverview,
  expandableOrderIds,
  goesToTarget,
  materialQuantities,
  operationPlan,
  operationStatus,
  orderExpandable,
  plannedFact,
  subOrderText,
  supplyText,
  type CoverText,
  type MoOverviewMaterial,
  type MoOverviewOrder,
} from "../../lib/moOverviewTree";
import { goesToText, nodeMarks, orderStatusNote, truncatedNotices } from "../../lib/structureTree";
import { MANUFACTURING_ORDER_STATUS_PILL, type StructureResult } from "../../lib/types";
import { OverviewLink, type OverviewContentProps } from "./OverviewLink";
import type { OverviewTarget } from "../../lib/overview";
import shared from "./OrderOverview.module.css";
import styles from "./ManufacturingOrderOverview.module.css";

type StatusPillInfo = { status: "running" | "delayed" | "stopped" | "done" | "draft"; label: string };
const statusPill = (status: string): StatusPillInfo | undefined => (MANUFACTURING_ORDER_STATUS_PILL as Record<string, StatusPillInfo | undefined>)[status];

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? shared.wide : undefined}>
      <div className={shared.label}>{label}</div>
      <div className={shared.value}>{children}</div>
    </div>
  );
}

interface TreeProps {
  today: string;
  open: ReadonlySet<string>;
  onToggle: (nodeId: string) => void;
  onOpen?: (target: OverviewTarget) => void;
}

// "· 8 st · Plåtgrossisten AB · inleverans 2 dec · 2 dagar för sent"
function CoverParts({ text }: { text: CoverText }) {
  return (
    <>
      {text.parts.map((part) => (
        <span key={part} className={styles.part}>
          {part}
        </span>
      ))}
      {text.late && <span className={`${styles.part} ${styles.late}`}>{text.late}</span>}
    </>
  );
}

// What covers the rest of a material row; a halvfabrikat-TO unfolds into its
// own operations and material.
function Covers({ material, ...tree }: TreeProps & { material: MoOverviewMaterial }) {
  const { today, open, onToggle, onOpen } = tree;
  const unit = material.row.unit;
  return (
    <ul className={styles.covers}>
      {material.need?.needDate && <li className={styles.need}>behövs {outlookDate(material.need.needDate, today)}</li>}
      {material.covers.map((cover) => {
        if (cover.kind === "missing") {
          const text = supplyText(cover.node, unit, today);
          return (
            <li key={cover.node.id} className={styles.cover}>
              <span className={styles.missing}>{text.label}</span>
              <CoverParts text={text} />
            </li>
          );
        }
        if (cover.kind === "supply") {
          const text = supplyText(cover.node, unit, today);
          const documentId = cover.node.supply === "purchase_order" ? cover.node.documentId : null;
          return (
            <li key={cover.node.id} className={styles.cover}>
              {documentId ? (
                <OverviewLink target={{ kind: "purchase_order", id: documentId }} onOpen={onOpen} className={shared.link}>
                  {text.label}
                </OverviewLink>
              ) : (
                <span className={styles.coverLabel}>{text.label}</span>
              )}
              <CoverParts text={text} />
            </li>
          );
        }
        const { node } = cover.order;
        const text = subOrderText(node, unit, today);
        const expandable = orderExpandable(cover.order);
        const expanded = expandable && open.has(node.id);
        const marks = nodeMarks(node);
        const branchId = `mo-overview-${node.id}`;
        return (
          <li key={node.id} className={styles.subOrder}>
            <div className={styles.cover}>
              {expandable ? (
                <button
                  type="button"
                  className={styles.toggle}
                  aria-expanded={expanded}
                  aria-controls={branchId}
                  aria-label={`${expanded ? "Fäll ihop" : "Fäll ut"} ${node.orderNumber}`}
                  onClick={() => onToggle(node.id)}
                >
                  {expanded ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                </button>
              ) : (
                <span className={styles.toggleSpace} aria-hidden />
              )}
              <OverviewLink target={{ kind: "manufacturing_order", id: node.manufacturingOrderId }} onOpen={onOpen} className={shared.link}>
                {text.label}
              </OverviewLink>
              <CoverParts text={text} />
              {marks.pills.map((mark) => (
                <span key={mark.label} className={styles.mark} title={mark.title}>
                  {mark.label}
                </span>
              ))}
            </div>
            {expanded && (
              <div id={branchId} className={styles.branch}>
                <OrderBlock order={cover.order} {...tree} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// One TO's Operationer and Material — the overview's own TO and, unfolded,
// every halvfabrikat-TO below it.
function OrderBlock({ order, ...tree }: TreeProps & { order: MoOverviewOrder }) {
  const { today, onOpen } = tree;
  const { node, materials } = order;
  const inPlan = orderStatusNote(node.orderStatus) === null;
  return (
    <div className={styles.order}>
      <section className={styles.section} aria-label={`Operationer ${node.orderNumber}`}>
        <h4 className={styles.sectionTitle}>Operationer</h4>
        {node.operations.length === 0 ? (
          <p className={styles.empty}>Inga operationer</p>
        ) : (
          <ul className={styles.ops}>
            {node.operations.map((op) => {
              const status = operationStatus(op);
              return (
                <li key={op.moOperationId} className={styles.op} data-done={op.status === "done" || undefined}>
                  <span className={styles.opMain}>
                    <span className={styles.opNo}>{op.sequenceNo}</span>
                    <span className={styles.opText}>
                      {op.description || op.workCenterName}
                      <span className={styles.opResource} title={op.workCenterName}>
                        {op.workCenterCode}
                        {op.description && op.workCenterName ? ` ${op.workCenterName}` : ""}
                      </span>
                    </span>
                  </span>
                  <span className={styles.opMeta}>
                    <span className={styles.opStatus} data-tone={status.tone}>
                      {status.text}
                    </span>
                    {operationPlan(op, today, inPlan).map((part) => (
                      <span key={part} className={styles.part}>
                        {part}
                      </span>
                    ))}
                    {op.planLocked && op.status !== "done" && (
                      <span className={styles.locked} title="Operationens dagar är låsta i planeringen">
                        <Lock size={11} aria-hidden />
                        Låst
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={styles.section} aria-label={`Material ${node.orderNumber}`}>
        <h4 className={styles.sectionTitle}>Material</h4>
        {materials.length === 0 ? (
          <p className={styles.empty}>Inget material</p>
        ) : (
          <div className={styles.materials}>
            <div className={styles.matHead} aria-hidden>
              <span>Artikel</span>
              <span className={styles.num}>Op</span>
              <span className={styles.num}>Antal</span>
              <span className={styles.num}>Uttaget</span>
              <span className={styles.num}>Kvar</span>
              <span>Enhet</span>
            </div>
            {materials.map((material) => {
              const { row } = material;
              const q = materialQuantities(row);
              return (
                <div key={row.materialRowId} className={styles.material}>
                  <div className={styles.matRow} data-done={q.done || undefined}>
                    <span className={styles.matArticle}>
                      <OverviewLink target={{ kind: "article", id: row.articleId }} onOpen={onOpen} className={shared.link}>
                        {row.articleNumber}
                      </OverviewLink>
                      <span className={styles.matName}>{row.articleName}</span>
                    </span>
                    <span className={styles.num} data-label="Op" data-empty={row.sequenceNo === null || undefined}>
                      {row.sequenceNo ?? "–"}
                    </span>
                    <span className={styles.num} data-label="Antal">
                      {q.planned}
                    </span>
                    <span className={styles.num} data-label="Uttaget">
                      {q.consumed}
                    </span>
                    <span className={`${styles.num} ${styles.rest}`} data-label="Kvar">
                      {q.remaining}
                    </span>
                    <span className={styles.unit}>{q.unit}</span>
                  </div>
                  {(material.covers.length > 0 || material.need?.needDate) && <Covers material={material} {...tree} />}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

// Tillverkningsorderöversikten: the TO's operations and ALL its material
// rows, and under a row with something left what covers it — stock, an
// inköpsorder or a halvfabrikat-TO that unfolds the same way. Read-only, no
// prices; the tree is the Strukturvy's (GET /planning/structure).
export function ManufacturingOrderOverviewContent({ id, onOpen, onLabel }: OverviewContentProps) {
  const [data, setData] = useState<StructureResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const root = useMemo(() => (data ? buildMoOverview(data.nodes) : null), [data]);
  const allIds = useMemo(() => (root ? expandableOrderIds(root) : []), [root]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    apiFetch<StructureResult>(`/api/v1/planning/structure?manufacturingOrderId=${encodeURIComponent(id)}&withMaterials=true`)
      .then((result) => {
        if (cancelled) return;
        const tree = buildMoOverview(result.nodes);
        setOpen(new Set(tree ? expandableOrderIds(tree, DEFAULT_OPEN_DEPTH) : []));
        setData(result);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(apiErrorMessage(err, "Kunde inte hämta tillverkningsorderöversikten"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const orderNumber = root?.node.orderNumber;
  useEffect(() => {
    if (orderNumber) onLabel?.(orderNumber);
  }, [orderNumber, onLabel]);

  const toggle = (nodeId: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(nodeId)) next.add(nodeId);
      return next;
    });

  const node = root?.node;
  const pill = node ? statusPill(node.orderStatus) : undefined;
  const allOpen = allIds.length > 0 && allIds.every((nodeId) => open.has(nodeId));
  const anyOpen = allIds.some((nodeId) => open.has(nodeId));

  return (
    <div>
      <FormError margin="below">{error}</FormError>

      {data && !root && !error && <p className={shared.hint}>Tillverkningsordern har ingen struktur att visa</p>}

      {data && root && node && (
        <>
          <div className={shared.head}>
            <span className={shared.title}>{node.orderNumber}</span>
            {pill && <StatusPill status={pill.status} label={pill.label} compact />}
            {nodeMarks(node).pills.map((mark) => (
              <span key={mark.label} title={mark.title}>
                <StatusPill status={mark.tone} label={mark.label} compact />
              </span>
            ))}
            {loading && <span className={shared.loading}>Hämtar…</span>}
          </div>

          <div className={shared.facts}>
            <Fact label="Artikel">
              <OverviewLink target={{ kind: "article", id: node.articleId }} onOpen={onOpen} className={shared.link}>
                {node.articleNumber}
              </OverviewLink>
              <span className={shared.rowName}>{node.articleName}</span>
            </Fact>
            <Fact label="Antal kvar">{formatQuantity(node.remainingQuantity)}</Fact>
            <Fact label="Färdigdatum">{node.dueDate ?? "—"}</Fact>
            <Fact label="Planerad">{plannedFact(node, data.today)}</Fact>
            {data.goesTo.length > 0 && (
              <Fact label="Går till" wide>
                <ul className={styles.goesTo}>
                  {data.goesTo.map((g, i) => {
                    const target = goesToTarget(g);
                    const text = goesToText(g, data.today);
                    return (
                      <li key={`${g.kind}:${g.documentId ?? ""}:${i}`} className={g.late ? styles.late : undefined}>
                        {target ? (
                          <OverviewLink target={target} onOpen={onOpen} className={styles.goesToLink}>
                            {text}
                          </OverviewLink>
                        ) : (
                          text
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Fact>
            )}
          </div>

          {truncatedNotices(data.truncated).map((text) => (
            <FormNotice key={text}>{text}</FormNotice>
          ))}

          {allIds.length > 0 && (
            <div className={styles.toolbar}>
              <button type="button" className={styles.toolbarButton} disabled={allOpen} onClick={() => setOpen(new Set(allIds))}>
                Fäll ut alla
              </button>
              <button type="button" className={styles.toolbarButton} disabled={!anyOpen} onClick={() => setOpen(new Set())}>
                Fäll ihop alla
              </button>
            </div>
          )}

          <OrderBlock order={root} today={data.today} open={open} onToggle={toggle} onOpen={onOpen} />
        </>
      )}

      {!data && !error && loading && <p className={shared.hint}>Hämtar…</p>}
    </div>
  );
}
