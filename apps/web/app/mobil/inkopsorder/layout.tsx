import { Suspense, type ReactNode } from "react";
import { MobileSplit } from "../../../components/mobile/MobileSplit";
import { MobilePurchaseOrders } from "../../../components/mobile/purchase/MobilePurchaseOrders";

// Inköpsorder in the mobile part: the purchase orders stay on the left while what they open
// is shown on the right on a wide screen (a tablet — MobileSplit), and come
// one at a time on a phone. The list is rendered here, once, so it keeps its
// view, search and place while orders open beside it.
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <MobileSplit
      root="/mobil/inkopsorder"
      list={
        <Suspense>
          <MobilePurchaseOrders />
        </Suspense>
      }
    >
      {children}
    </MobileSplit>
  );
}
