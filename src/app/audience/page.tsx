import Link from "next/link";
import { redirect } from "next/navigation";
import { Instagram, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";

export default async function AudiencePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [{ data: account }, { data: insight }] = await Promise.all([
    supabase
      .from("connected_accounts")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "connected")
      .maybeSingle(),
    supabase
      .from("audience_insights")
      .select("*")
      .eq("user_id", user.id)
      .order("fetched_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Users className="h-6 w-6 text-violet-400" />
            Audience Intelligence
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Verified follower demographics, active hours, and comment themes from your connected Instagram Professional account.
          </p>
        </div>

        {!account ? (
          <div className="p-10 rounded-2xl bg-[#0f1420] border border-slate-800 text-center space-y-4">
            <Instagram className="h-10 w-10 text-pink-400 mx-auto" />
            <h2 className="text-lg font-bold text-white">Connect Your Instagram Business Account</h2>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Audience demographics and follower metrics require an authorized Meta Graph API connection. No simulated demographics are displayed.
            </p>
            <Link
              href="/settings"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
            >
              Go to Connection Settings
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
              <div className="text-xs text-slate-400">Connected Handle</div>
              <div className="text-xl font-bold text-white mt-2">@{account.username}</div>
              <div className="text-xs text-emerald-400 mt-1">Account Type: {account.account_type}</div>
            </div>
            <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
              <div className="text-xs text-slate-400">Followers Count</div>
              <div className="text-2xl font-bold text-white mt-2">
                {account.followers_count != null
                  ? account.followers_count.toLocaleString()
                  : "Available once 100+ followers"}
              </div>
            </div>
            <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
              <div className="text-xs text-slate-400">28-Day Reached Accounts</div>
              <div className="text-2xl font-bold text-cyan-400 mt-2">
                {insight?.reached_accounts_28d != null
                  ? insight.reached_accounts_28d.toLocaleString()
                  : "Sync via Analytics"}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
