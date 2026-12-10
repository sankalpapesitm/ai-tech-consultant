import { useState, type FormEvent } from "react";
import { Lock, Sparkles } from "lucide-react";
import { api } from "../services/api";
import { Button, Card, ErrorBanner } from "./ui";

export function LoginGate({ onSuccess }: { onSuccess: () => void }) {
  const [email, setEmail] = useState("consultant@aitech.dev");
  const [password, setPassword] = useState("DemoUser123!");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setError("Email and password are required.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await api.login(email.trim(), password);
      onSuccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-md space-y-6 border-violet-500/20">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-blue-600 shadow-lg shadow-violet-900/40">
            <Sparkles className="h-6 w-6 text-white" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">AI Tech Consultant</h1>
          <p className="text-sm text-slate-400">
            Autonomous AI System for Software Businesses
          </p>
        </div>

        {error && <ErrorBanner message={error} />}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-400">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-navy-950/90 px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-400">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-navy-950/90 px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
            />
          </div>
          <Button type="submit" disabled={loading} className="w-full py-2.5">
            <Lock className="h-4 w-4" />
            {loading ? "Authenticating..." : "Sign In to Console"}
          </Button>
        </form>

        <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-3 text-xs text-slate-400">
          <div className="font-medium text-slate-300">Demo Account</div>
          <div>Email: <code className="text-violet-300">consultant@aitech.dev</code></div>
          <div>Password: <code className="text-violet-300">DemoUser123!</code></div>
        </div>
      </Card>
    </div>
  );
}
