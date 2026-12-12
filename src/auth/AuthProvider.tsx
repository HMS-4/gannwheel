import { onAuthStateChanged, type User } from "firebase/auth";
import { doc, onSnapshot, type Timestamp } from "firebase/firestore";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { auth, db } from "./firebase";

export interface Enrollment {
  email: string;
  status: "active" | "revoked";
  plan: string;
  expiresAt: Timestamp | null;
}

export type AccessStatus =
  | "loading"   // still checking
  | "active"    // enrolled, plan valid
  | "expired"   // enrolled, but plan has ended
  | "revoked"   // refunded / cancelled
  | "none";     // no enrollment for this email

interface AuthContextType {
  user: User | null;
  loading: boolean;
  access: AccessStatus;
  enrollment: Enrollment | null;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  access: "loading",
  enrollment: null,
});

function accessFor(enrollment: Enrollment | null): AccessStatus {
  if (!enrollment) return "none";
  if (enrollment.status !== "active") return "revoked";
  if (enrollment.expiresAt && enrollment.expiresAt.toMillis() < Date.now()) {
    return "expired";
  }
  return "active";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [access, setAccess] = useState<AccessStatus>("loading");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);

  useEffect(() => {
    let stopEnrollmentListener: (() => void) | null = null;

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      stopEnrollmentListener?.();
      stopEnrollmentListener = null;

      setUser(currentUser);

      const email = currentUser?.email?.toLowerCase();

      if (!currentUser || !email) {
        setEnrollment(null);
        setAccess("none");
        setLoading(false);
        return;
      }

      setAccess("loading");

      // Live listener: if the enrollment arrives a few seconds after
      // the student logs in, or gets revoked, the app updates by itself.
      stopEnrollmentListener = onSnapshot(
        doc(db, "enrollments", email),
        (snap) => {
          const data = snap.exists() ? (snap.data() as Enrollment) : null;
          setEnrollment(data);
          setAccess(accessFor(data));
          setLoading(false);
        },
        (error) => {
          console.error("Could not check enrollment:", error);
          setEnrollment(null);
          setAccess("none");
          setLoading(false);
        },
      );
    });

    return () => {
      stopEnrollmentListener?.();
      unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, access, enrollment }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}
