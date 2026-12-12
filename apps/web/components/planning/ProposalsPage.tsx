import { AppShell } from "../AppShell";
import { HelpLink } from "../ui/HelpLink";
import { ProposalsPageClient, type ProposalsArea } from "./ProposalsPageClient";
import { getListPageSize } from "../../lib/listPageSize";
import { PROPOSAL_PAGES } from "../../lib/proposals";
import shellStyles from "../AppShell.module.css";

// Inköpsförslag / Tillverkningsförslag — the routine fetches and mutates
// client-side (editable proposal quantities, selection, a refetch after the
// orders are created), so the server part only reads the user's "rader per
// sida" and owns the shell and the topbar.
export async function ProposalsPage({ area }: { area: ProposalsArea }) {
  const pageSize = await getListPageSize();
  const page = PROPOSAL_PAGES[area];
  return (
    <AppShell>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>{page.title}</div>
          <div className={shellStyles.meta}>{page.meta}</div>
        </div>
        <HelpLink chapter={page.helpChapter} anchor={page.helpAnchor} label={`Hjälp om ${page.title.toLowerCase()}`} />
      </div>

      <ProposalsPageClient pageSize={pageSize} area={area} />
    </AppShell>
  );
}
