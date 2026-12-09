import { Suspense, type ReactNode } from "react";
import { MobileSplit } from "../../../components/mobile/MobileSplit";
import { MobileManufacturingOrderList } from "../../../components/mobile/manufacturing/MobileManufacturingOrderList";

// Tillverkningsorder in the mobile part: the orders stay on the left while
// the one opened is shown on the right on a wide screen (a tablet —
// MobileSplit), and come one at a time on a phone. The list is rendered
// here, once, so it keeps its view, search and place while orders open
// beside it.
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <MobileSplit
      root="/mobil/tillverkningsorder"
      list={
        <Suspense>
          <MobileManufacturingOrderList />
        </Suspense>
      }
    >
      {children}
    </MobileSplit>
  );
}
