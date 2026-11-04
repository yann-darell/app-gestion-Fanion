import React, { useState, useEffect } from "react";
import { HashRouter, Routes, Route, Navigate, Outlet, useLocation } from "react-router-dom";
import { supabase, isRouteAllowedForRole } from "@fanion/shared";
import logoFanion from "./assets/logo_fanion.webp";
import Sidebar from "./components/layout/Sidebar";
import Header from "./components/layout/Header";
import { ClassesPage } from "./pages/classes/ClassesPage";
import StudentsPage from "./pages/students/StudentsPage";
import StudentDetailPage from "./pages/students/StudentDetailPage";
import { SubjectsPage } from "./pages/subjects/SubjectsPage";
import { CoefficientsPage } from "./pages/subjects/CoefficientsPage";
import { TeacherAssignmentsPage } from "./pages/assignments/TeacherAssignmentsPage";
import { TeacherOverviewPage } from "./pages/assignments/TeacherOverviewPage";
import { UserAccountsPage } from "./pages/users/UserAccountsPage";
import { TeacherGradesPage } from "./pages/teacher/TeacherGradesPage";
import { TeacherEvolutionPage } from "./pages/teacher/TeacherEvolutionPage";
import { BulletinsPdfPage } from "./pages/reports/BulletinsPdfPage";
import { ClassReportPage } from "./pages/reports/ClassReportPage";
import { GlobalStatsPage } from "./pages/reports/GlobalStatsPage";
import { FeeSchedulePage } from "./pages/finance/FeeSchedulePage";
import { PaymentEntryPage } from "./pages/finance/PaymentEntryPage";
import { ClassFinancialReportPage } from "./pages/finance/ClassFinancialReportPage";
import { AdminGradesPage } from "./pages/grades/AdminGradesPage";
import { SettingsPage } from "./pages/settings/SettingsPage";
import { DashboardPage } from "./pages/dashboard/DashboardPage";
import { MailIcon, LockIcon, EyeIcon, EyeOffIcon } from "./components/ui/Icons";

type Profile = {
  id: string;
  full_name: string;
  role: string;
  division_scope?: string | null;
};

// ─── ÉCRAN : Définir / Réinitialiser le mot de passe ─────────────────────────
const SetPasswordScreen: React.FC<{ onSuccess: () => void }> = ({ onSuccess }) => {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError("Le mot de passe doit contenir au moins 10 caractères.");
      return;
    }
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    const hasSpecialChar = /[^A-Za-z0-9]/.test(password);

    if (!hasUpperCase || !hasLowerCase || !hasNumber || !hasSpecialChar) {
      setError("Le mot de passe doit inclure au moins une majuscule, une minuscule, un chiffre et un caractère spécial.");
      return;
    }
    if (password !== confirm) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }
    try {
      setLoading(true);
      const { error: updateErr } = await supabase.auth.updateUser({ password });
      if (updateErr) throw updateErr;
      setSuccess(true);
      setTimeout(() => onSuccess(), 1500);
    } catch (err: any) {
      setError(err.message || "Erreur lors de la définition du mot de passe.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink font-sans flex flex-col justify-between">
      <header className="border-b border-[#E4E0D6] bg-white py-3 px-6 shadow-sm flex-shrink-0">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src={logoFanion} alt="Logo Le Fanion" className="w-10 h-10 object-contain" />
            <h1 className="text-xl font-display font-bold tracking-tight">Le Fanion</h1>
          </div>
          <span className="text-xs px-2.5 py-1 rounded bg-[#150A5E] text-white font-semibold tracking-wider uppercase">Portail Bureau</span>
        </div>
      </header>

      <main className="flex-grow flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#E4E0D6] rounded p-8 shadow-sm">
          <div className="text-center mb-6 flex flex-col items-center">
            <img src={logoFanion} alt="Blason Collège Le Fanion" className="w-20 h-20 object-contain mb-3 drop-shadow-sm" />
            <h2 className="text-2xl font-display font-bold mb-1">Définir votre mot de passe</h2>
            <p className="text-sm text-slate max-w-xs leading-relaxed">
              Bienvenue sur la plateforme Le Fanion. Veuillez choisir un mot de passe sécurisé pour accéder à votre espace.
            </p>
          </div>

          {success ? (
            <div className="p-4 bg-green-50 border border-green-300 text-green-700 text-sm rounded font-semibold text-center">
              Mot de passe défini avec succès. Redirection en cours…
            </div>
          ) : (
            <>
              {error && (
                <div className="mb-4 p-3 bg-red-50 border border-[#B3432E] text-[#B3432E] text-sm rounded font-medium">
                  {error}
                </div>
              )}
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate uppercase mb-1">Nouveau mot de passe</label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate">
                      <LockIcon className="w-4 h-4" />
                    </span>
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-9 pr-10 py-2 border border-[#E4E0D6] rounded focus:outline-none focus:ring-1 focus:ring-[#150A5E] bg-[#FAF9F5] text-sm"
                      placeholder="Minimum 10 caractères (maj, min, chiffre, symbole)"
                      required
                      minLength={10}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate hover:text-ink focus:outline-none"
                      tabIndex={-1}
                      aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    >
                      {showPassword ? <EyeOffIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate uppercase mb-1">Confirmer le mot de passe</label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate">
                      <LockIcon className="w-4 h-4" />
                    </span>
                    <input
                      type={showConfirm ? "text" : "password"}
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      className="w-full pl-9 pr-10 py-2 border border-[#E4E0D6] rounded focus:outline-none focus:ring-1 focus:ring-[#150A5E] bg-[#FAF9F5] text-sm"
                      placeholder="Répétez le mot de passe"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm(!showConfirm)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate hover:text-ink focus:outline-none"
                      tabIndex={-1}
                      aria-label={showConfirm ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    >
                      {showConfirm ? <EyeOffIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={loading}
                  className="w-full py-2 bg-[#150A5E] hover:bg-opacity-90 text-white rounded text-sm font-semibold transition disabled:opacity-50">
                  {loading ? "Enregistrement…" : "Définir mon mot de passe"}
                </button>
              </form>
            </>
          )}
        </div>
      </main>

      <footer className="border-t border-[#E4E0D6] py-3 text-center text-xs text-slate bg-white flex-shrink-0">
        Collège Privé Bilingue Le Fanion — &copy; {new Date().getFullYear()} — Yaoundé, Cameroun
      </footer>
    </div>
  );
};

// ─── Détection du type de lien Supabase dans l'URL ───────────────────────────
// En Electron/HashRouter, les params Supabase arrivent dans window.location.href après la redirection
function detectSupabaseLinkType(): "invite" | "recovery" | null {
  const fullUrl = window.location.href;
  // Supabase place les paramètres dans le fragment : #access_token=...&type=invite
  // En HashRouter cela peut apparaître dans une portion après le path hash
  const hashIdx = fullUrl.lastIndexOf("#");
  if (hashIdx === -1) return null;
  const fragment = fullUrl.slice(hashIdx + 1);
  const params = new URLSearchParams(fragment);
  const type = params.get("type");
  const token = params.get("access_token");
  if (token && (type === "invite" || type === "recovery")) {
    return type;
  }
  return null;
}

// ─── GARDE RBAC ──────────────────────────────────────────────────────────────
const ProtectedRoute: React.FC<{ userRole?: string; children?: React.ReactNode }> = ({ userRole, children }) => {
  const location = useLocation();
  if (!userRole) return null;
  const isAllowed = isRouteAllowedForRole(location.pathname, userRole);
  if (!isAllowed) return <Navigate to="/" replace />;
  return children ? <>{children}</> : <Outlet />;
};

// ─── ÉCRAN D'ACCUEIL SELON RÔLE ──────────────────────────────────────────────
const HomePage: React.FC<{ userRole?: string }> = ({ userRole }) => {
  if (userRole === "principal" || userRole === "directeur_etudes") {
    return <Navigate to="/dashboard" replace />;
  }
  if (userRole === "enseignant") {
    return <Navigate to="/teacher/grades" replace />;
  }
  return (
    <div className="min-h-[80vh] flex flex-col items-center justify-center p-6 text-center">
      <div className="w-16 h-16 rounded-full bg-slate/10 flex items-center justify-center mb-4 text-slate">
        <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
        </svg>
      </div>
      <h2 className="text-xl font-display font-bold mb-2 text-ink">Chargement…</h2>
    </div>
  );
};

export default function App() {
  const [session, setSession] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // User Profile
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  // true si l'URL contient un lien d'invitation/récupération Supabase
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState(() => detectSupabaseLinkType() !== null);

  // Check auth session
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  const fetchUserProfile = async (userId: string) => {
    try {
      setLoadingProfile(true);
      setError(null);
      const { data, error: err } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .single();

      if (err) throw err;
      setProfile(data);
    } catch (err: any) {
      console.error("Erreur profil:", err);
      setError("Erreur lors du chargement du profil.");
    } finally {
      setLoadingProfile(false);
    }
  };

  const handlePasswordSetupSuccess = async () => {
    // Nettoyer le fragment d'URL pour éviter une re-détection au rechargement
    window.history.replaceState(null, "", window.location.pathname);
    setNeedsPasswordSetup(false);
    const { data: { session: currentSession } } = await supabase.auth.getSession();
    if (currentSession?.user?.id) {
      setSession(currentSession);
      fetchUserProfile(currentSession.user.id);
    }
  };

  // Fetch profile when session changes (sauf pendant la définition de mot de passe)
  useEffect(() => {
    if (session?.user?.id && !needsPasswordSetup) {
      fetchUserProfile(session.user.id);
    } else if (!session) {
      setProfile(null);
    }
  }, [session, needsPasswordSetup]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;

    try {
      setLoading(true);
      setError(null);
      const { error: loginErr } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (loginErr) throw loginErr;
    } catch (err: any) {
      setError(err.message || "Identifiants invalides.");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      setLoading(true);
      await supabase.auth.signOut();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // PRIORITÉ 1 : Lien d'invitation / récupération → définition du mot de passe
  // ═══════════════════════════════════════════════════════════════════════════
  if (needsPasswordSetup) {
    return <SetPasswordScreen onSuccess={handlePasswordSetupSuccess} />;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PRIORITÉ 2 : Non connecté → Écran de connexion
  // ═══════════════════════════════════════════════════════════════════════════
  if (!session) {
    return (
      <div className="min-h-screen bg-paper text-ink font-sans flex flex-col justify-between">
        {/* Header */}
        <header className="border-b border-[#E4E0D6] bg-white py-3 px-6 shadow-sm flex-shrink-0">
          <div className="max-w-4xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img
                src={logoFanion}
                alt="Logo Le Fanion"
                className="w-10 h-10 object-contain"
              />
              <h1 className="text-xl font-display font-bold tracking-tight">Le Fanion</h1>
            </div>
            <span className="text-xs px-2.5 py-1 rounded bg-[#150A5E] text-white font-semibold tracking-wider uppercase">
              Portail Bureau
            </span>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-grow flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-[#E4E0D6] rounded p-8 shadow-sm">
            <div className="text-center mb-6 flex flex-col items-center">
              <img
                src={logoFanion}
                alt="Blason Collège Le Fanion"
                className="w-20 h-20 object-contain mb-3 drop-shadow-sm"
              />
              <h2 className="text-2xl font-display font-bold mb-1">Portail d'Accès Bureau</h2>
              <p className="text-sm text-slate">Connectez-vous pour accéder à l'application</p>
            </div>

            {error && (
              <div className="mb-4 p-3 bg-red-50 border border-[#B3432E] text-[#B3432E] text-sm rounded font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate uppercase mb-1">
                  Adresse email
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate">
                    <MailIcon className="w-4 h-4" />
                  </span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 border border-[#E4E0D6] rounded focus:outline-none focus:ring-1 focus:ring-[#150A5E] bg-[#FAF9F5] text-sm"
                    placeholder="nom@lefanion.com"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate uppercase mb-1">
                  Mot de passe
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate">
                    <LockIcon className="w-4 h-4" />
                  </span>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-9 pr-10 py-2 border border-[#E4E0D6] rounded focus:outline-none focus:ring-1 focus:ring-[#150A5E] bg-[#FAF9F5] text-sm"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate hover:text-ink focus:outline-none"
                    tabIndex={-1}
                    aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  >
                    {showPassword ? <EyeOffIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 bg-[#150A5E] hover:bg-opacity-90 text-white rounded text-sm font-semibold transition disabled:opacity-50"
              >
                {loading ? "Connexion..." : "Se connecter"}
              </button>
            </form>
          </div>
        </main>

        {/* Footer */}
        <footer className="border-t border-[#E4E0D6] py-3 text-center text-xs text-slate bg-white flex-shrink-0">
          Collège Privé Bilingue Le Fanion — &copy; {new Date().getFullYear()} — Yaoundé, Cameroun
        </footer>
      </div>
    );
  }

  // Layout wrapper component
  const MainLayout = () => {
    const mainRef = React.useRef<HTMLElement>(null);
    const mainScrollTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);

    const handleMainScroll = () => {
      if (mainRef.current) {
        mainRef.current.classList.add("is-scrolling");
        if (mainScrollTimeoutRef.current) {
          clearTimeout(mainScrollTimeoutRef.current);
        }
        mainScrollTimeoutRef.current = setTimeout(() => {
          if (mainRef.current) {
            mainRef.current.classList.remove("is-scrolling");
          }
        }, 1000);
      }
    };

    useEffect(() => {
      return () => {
        if (mainScrollTimeoutRef.current) {
          clearTimeout(mainScrollTimeoutRef.current);
        }
      };
    }, []);

    return (
      <div className="flex h-screen w-screen overflow-hidden bg-paper text-ink">
        <Sidebar userRole={profile?.role} />
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <Header 
            userFullName={profile?.full_name} 
            userRole={profile?.role} 
            onLogout={handleLogout} 
          />
          <main 
            ref={mainRef}
            onScroll={handleMainScroll}
            className="flex-1 overflow-y-auto custom-scrollbar"
          >
            {loadingProfile ? (
              <div className="py-12 text-center text-slate font-medium text-sm">
                Chargement du profil...
              </div>
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>
    );
  };


  /* Authenticated Router avec protection RBAC */
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<HomePage userRole={profile?.role} />} />
          
          <Route element={<ProtectedRoute userRole={profile?.role} />}>
            <Route path="dashboard" element={<DashboardPage userRole={profile?.role} />} />
            <Route path="classes" element={<ClassesPage userRole={profile?.role} />} />
            <Route path="students" element={<StudentsPage userRole={profile?.role} />} />
            <Route path="students/:id" element={<StudentDetailPage userRole={profile?.role} />} />
            
            <Route path="subjects" element={<SubjectsPage userRole={profile?.role} />} />
            <Route path="subjects/coefficients" element={<CoefficientsPage userRole={profile?.role} />} />
            
            <Route path="assignments" element={<TeacherAssignmentsPage userRole={profile?.role} />} />
            <Route path="assignments/overview" element={<TeacherOverviewPage userRole={profile?.role} />} />
            
            <Route path="reports/class" element={<ClassReportPage userRole={profile?.role} />} />
            <Route path="reports/global-stats" element={<GlobalStatsPage userRole={profile?.role} />} />
            <Route path="bulletins" element={<BulletinsPdfPage userRole={profile?.role} />} />
            
            <Route path="finance/fee-schedule" element={<FeeSchedulePage userRole={profile?.role} />} />
            <Route path="finance/payments" element={<PaymentEntryPage userRole={profile?.role} />} />
            <Route path="finance/class-report" element={<ClassFinancialReportPage userRole={profile?.role} />} />
            <Route path="users" element={<UserAccountsPage userRole={profile?.role} />} />

            {/* ── Routes Enseignant D3 ── */}
            <Route path="teacher/grades" element={<TeacherGradesPage userRole={profile?.role} />} />
            <Route path="teacher/evolution" element={<TeacherEvolutionPage userRole={profile?.role} />} />

            {/* ── Saisie des notes Direction (Bloc B) ── */}
            <Route path="grades" element={<AdminGradesPage userRole={profile?.role} />} />
            <Route path="finance" element={<Navigate to="/finance/class-report" replace />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}