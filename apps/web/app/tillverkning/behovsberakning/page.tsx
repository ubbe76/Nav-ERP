import { redirect } from "next/navigation";

// Behovsberäkningen became Inköpsförslag and Tillverkningsförslag
// (2026-12-12). Only Tillverkning could open it, so an old link, favorite or
// saved tab goes to Tillverkningsförslag, with its filters.
export default async function BehovsberakningRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.set(key, v);
  }
  // The old page's Alla/Artiklar/Lego and type filters have no meaning there.
  params.delete("kind");
  params.delete("type");
  const qs = params.toString();
  redirect(`/tillverkning/tillverkningsforslag${qs ? `?${qs}` : ""}`);
}
