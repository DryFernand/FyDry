"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { enterDemoMode, exitDemoMode } from "@/lib/demo";
import DashboardLayout from "./DashboardLayout";

export default function DemoDashboard() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    enterDemoMode();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage solo existe en el cliente y debe activarse antes de montar el panel
    setReady(true);
    return () => {
      exitDemoMode();
    };
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen bg-zinc-50 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-700 text-white flex items-center justify-center font-bold text-sm shadow-md">
            FD
          </div>
          <div className="flex items-center gap-2 text-zinc-500 text-xs font-medium">
            <Loader2 className="w-4 h-4 animate-spin text-zinc-900" />
            <span>Preparando modo demo...</span>
          </div>
        </div>
      </div>
    );
  }

  return <DashboardLayout demoMode />;
}
