import { MobileSplitEmpty } from "../../../components/mobile/MobileSplit";

// The section's own address: the list is the layout's (MobileSplit) — on a
// phone it is what shows here; on a wide screen this is the right side
// before anything is chosen.
export default function Page() {
  return <MobileSplitEmpty>Välj en inköpsorder i listan, eller skapa en ny.</MobileSplitEmpty>;
}
