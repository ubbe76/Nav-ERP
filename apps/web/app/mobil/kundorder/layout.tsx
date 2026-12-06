import { Suspense, type ReactNode } from "react";
import { MobileSplit } from "../../../components/mobile/MobileSplit";
import { MobileSalesOrderList } from "../../../components/mobile/salesorder/MobileSalesOrderList";

// Kundorder in the mobile part: the customer orders stay on the left while what they open
// is shown on the right on a wide screen (a tablet — MobileSplit), and come
// one at a time on a phone. The list is rendered here, once, so it keeps its
// view, search and place while orders open beside it.
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <MobileSplit
      root="/mobil/kundorder"
      list={
        <Suspense>
          <MobileSalesOrderList />
        </Suspense>
      }
    >
      {children}
    </MobileSplit>
  );
}
