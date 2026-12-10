import { useEffect, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  Activity,
  BookOpen,
  Bot,
  FileText,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareWarning,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { api, clearAuthSession, getStoredUser } from "../services/api";
import { Badge } from "../components/ui";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/knowledge", label: "Knowledge Brain", icon: BookOpen },
  { to: "/inbox", label: "Inbox Agent", icon: Inbox },
  { to: "/meetings", label: "Meeting Intelligence", icon: FileText },
  { to: "/reviews", label: "Human Review Queue", icon: MessageSquareWarning },
  { to: "/evals", label: "Evaluation Center", icon: FlaskConical },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/api-docs", label: "API Docs", icon: Activity },
];

export function AppLayout({
  children,
  onLogout,
}: {
  children: ReactNode;
  onLogout: () => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [health, setHealth] = useState({ kb: false, inbox: false, meeting: false });
  const [aiMode, setAiMode] = useState<string>("mock");
  const userEmail = getStoredUser() ?? "consultant@aitech.dev";

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const h = await api.healthAll();
      if (mounted) setHealth(h);
      try {
        const st = (await api.kbStatus()) as { ai_mode?: string };
        if (mounted && st.ai_mode) setAiMode(st.ai_mode);
      } catch {
        // ignore
      }
    };
    load();
    const timer = setInterval(load, 20000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const handleLogout = () => {
    clearAuthSession();
    onLogout();
  };

  return (
    <div className="flex min-h-screen text-slate-100">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 transform border-r border-slate-800/80 bg-navy-900/95 backdrop-blur transition-transform lg:static lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-600">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">AI Tech Consultant</div>
              <div className="text-[11px] text-slate-400">Autonomous SaaS Suite</div>
            </div>
          </div>
          <button onClick={() => setMobileOpen(false)} className="lg:hidden text-slate-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-1 p-3">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-gradient-to-r from-violet-600/25 to-blue-600/20 text-white border border-violet-500/30"
                    : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto border-t border-slate-800/80 p-4 text-xs text-slate-400 space-y-2">
          <div className="flex items-center justify-between">
            <span>Knowledge Brain</span>
            <span className={`h-2 w-2 rounded-full ${health.kb ? "bg-emerald-400" : "bg-rose-500"}`} />
          </div>
          <div className="flex items-center justify-between">
            <span>Inbox Agent</span>
            <span className={`h-2 w-2 rounded-full ${health.inbox ? "bg-emerald-400" : "bg-rose-500"}`} />
          </div>
          <div className="flex items-center justify-between">
            <span>Meeting Agent</span>
            <span className={`h-2 w-2 rounded-full ${health.meeting ? "bg-emerald-400" : "bg-rose-500"}`} />
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-800/80 bg-navy-950/85 px-6 backdrop-blur">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileOpen(true)} className="lg:hidden text-slate-300">
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Bot className="h-4 w-4 text-violet-400" />
              <span>AI Mode:</span>
              <Badge tone={aiMode === "live" ? "emerald" : "amber"}>
                {aiMode === "live" ? "Claude Live API" : "Mock / Demo Mode (Simulated)"}
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <span className="hidden sm:inline text-xs text-slate-400">{userEmail}</span>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
