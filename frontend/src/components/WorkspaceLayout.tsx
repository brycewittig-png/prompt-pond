import { Outlet } from "react-router-dom";
import Navbar from "@/components/Navbar";

export default function WorkspaceLayout() {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}

