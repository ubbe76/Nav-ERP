import { ProposalsPage } from "../../../components/planning/ProposalsPage";

// Tillverkningsförslag (Tillverkning → Planering): made articles and
// configured sales-order rows of the need calculation.
export default async function TillverkningsforslagPage() {
  return <ProposalsPage area="manufacture" />;
}
