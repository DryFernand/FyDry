import type { Metadata } from "next";
import DemoDashboard from "@/components/dashboard/DemoDashboard";

export const metadata: Metadata = {
  title: "Demo interactivo",
  robots: { index: false, follow: false },
};

export default function DemoPage() {
  return <DemoDashboard />;
}
