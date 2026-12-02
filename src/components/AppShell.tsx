"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clapperboard,
  Film,
  LayoutDashboard,
  LogOut,
  Menu,
  Send,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/create", label: "Create Studio", icon: Sparkles },
  { href: "/stories", label: "Stories", icon: BookOpen },
  { href: "/videos", label: "Videos & Render", icon: Film },
  { href: "/approvals", label: "Approval Centre", icon: CheckCircle2 },
  { href: "/published", label: "Published", icon: Send },
  { href: "/analytics", label: "Analytics & AI", icon: BarChart3 },
  { href: "/audience", label: "Audience", icon: Users },
  { href: "/settings", label: "Settings & Cron", icon: Settings },
];

export function AppShell({
  children,
  userEmail,
  pendingApprovalsCount = 0,
}: {
  children: React.ReactNode;
  userEmail?: string;
  pendingApprovalsCount?: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex bg-[#07090f] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-68 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0b0f19] border-r border-slate-800/80">
        <div className="flex items-center gap-3 px-6 h-16 border-b border-slate-800/80">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-violet-600/20">
            <Clapperboard className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-tight text-white">Cartoon Reel Studio</div>
            <div className="text-[11px] text-cyan-400 font-medium">Autonomous Cloud AI</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? "bg-gradient-to-r from-violet-600/20 to-cyan-500/10 text-white border border-violet-500/30"
                    : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/50"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${active ? "text-cyan-400" : "text-slate-500"}`} />
                  {item.label}
                </span>
                {item.href === "/approvals" && pendingApprovalsCount > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    {pendingApprovalsCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          {userEmail && (
            <div className="px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-800 text-xs text-slate-400 truncate">
              {userEmail}
            </div>
          )}
          <button
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Header + Drawer */}
      <div className="flex-1 lg:pl-68 flex flex-col min-w-0">
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-14 bg-[#0b0f19]/95 backdrop-blur border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Clapperboard className="h-5 w-5 text-cyan-400" />
            <span className="font-bold text-sm">Cartoon Reel Studio</span>
          </div>
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300"
            aria-label="Toggle Menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>

        {mobileOpen && (
          <div className="lg:hidden fixed inset-0 z-40 bg-black/80 backdrop-blur-sm">
            <div className="w-72 h-full bg-[#0b0f19] border-r border-slate-800 p-4 flex flex-col">
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <span className="font-bold text-sm">Navigation</span>
                <button onClick={() => setMobileOpen(false)} className="p-1.5 text-slate-400">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 py-4 space-y-1 overflow-y-auto">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm ${
                        active
                          ? "bg-violet-600/20 text-white border border-violet-500/30"
                          : "text-slate-400 hover:bg-slate-800/60"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4 text-cyan-400" />
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
              </nav>
              <button
                onClick={handleSignOut}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs bg-slate-900 border border-slate-800"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
