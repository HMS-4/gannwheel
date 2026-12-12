import { Navigate } from "react-router-dom";
import type { ReactNode } from "react";
import { signOut } from "firebase/auth";

import { useAuth, type AccessStatus } from "../auth/AuthProvider";
import { auth } from "../auth/firebase";

type Props = {
  children: ReactNode;
};

const MESSAGES: Record<Exclude<AccessStatus, "active" | "loading">, string> = {
  none: "We couldn't find an enrollment for this email. Please sign in with the same email you used to enroll in the course.",
  expired: "Your plan has expired. Please renew your enrollment to continue.",
  revoked: "Access for this email has been cancelled. Please contact support if you think this is a mistake.",
};

export default function ProtectedRoute({ children }: Props) {
  const { user, loading, access } = useAuth();

  if (loading || access === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        Loading...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (access !== "active") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-6">
        <div className="w-full max-w-[420px] rounded-3xl border border-cyan-500/20 bg-slate-900 p-10 text-center shadow-2xl">
          <h1 className="text-2xl font-bold text-white">Access not available</h1>

          <p className="mt-4 text-slate-300">{MESSAGES[access]}</p>

          <p className="mt-4 text-sm text-cyan-400">Signed in as {user.email}</p>

          <button
            onClick={() => signOut(auth)}
            className="mt-8 w-full rounded-xl bg-cyan-500 py-3 font-semibold text-slate-950 transition hover:bg-cyan-400"
          >
            Sign in with a different email
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}