import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useRef,
} from "react";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Globe2,
  Sun,
  Moon,
  Settings,
  ArrowUpRight,
  Menu,
  X,
  LogOut,
  Bell,
  Wallet,
  ShieldCheck,
  Ellipsis,
  Home,
  CreditCard,
  MessageCircle,
  Users,
} from "lucide-react";
import "./navigation.css";
import "./mobile.css";
import SiteFooter from "./SiteFooter";
import { navigationSections, canOpenTab, matchesTab, taskGroups, financeMenu, duesTab } from "./navigation";
import { TenantBrand } from "./TenantBrand";
import { LanguagePicker, useLanguage } from "./i18n";
import { impact, impactRole, ImpactDocumentTitle, ImpactPageContext } from "./brand";
import { api, type Workspace } from "./api";
// Lazy pages keep the same context even when this shell is hot-reloaded.
import { WorkspaceContext as Context, useWorkspace } from "./WorkspaceContext";
export { useWorkspace } from "./WorkspaceContext";
const IdCards = lazy(() => import("./cards/IdCards"));
const MyIdCard = lazy(() =>
  import("./cards/IdCards").then((m) => ({ default: m.MyIdCard })),
);
const PlatformAdminDashboard = lazy(() => import("./pages/PlatformAdminDashboard"));
const RoleHome = lazy(() => import("./pages/RoleHome"));
const IdVerification = lazy(() =>
  import("./cards/IdCards").then((m) => ({ default: m.IdVerification })),
);
const RequestOrganization = lazy(() => import("./pages/RequestOrganization"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Organizations = lazy(() => import("./pages/StructureManagement"));
const OrganizationIntelligence = lazy(() => import("./pages/Organizations"));
const Administration = lazy(() => import("./pages/Administration"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const Audit = lazy(() => import("./pages/Audit"));
const Profile = lazy(() => import("./pages/Profile"));
const Auth = lazy(() => import("./pages/Auth"));
const Members = lazy(() => import("./pages/Members"));
const MembershipAlerts = lazy(() => import("./pages/MembershipAlerts"));
const Networking = lazy(() => import("./pages/Networking"));
const PublicActivityCertificate = lazy(() => import("./pages/CommunityGrowth").then(m=>({default:m.PublicActivityCertificate})));
const PublicActivities = lazy(() => import("./pages/PublicActivities"));
const Community = lazy(() => import("./pages/Community"));
const PersonMemberProfile = lazy(() => import("./pages/PersonMemberProfile"));
const MemberProfile = lazy(() => import("./pages/MemberProfile"));
const MemberPortal = lazy(() => import("./pages/MemberPortal"));
const MyClubMembers = lazy(() => import("./pages/MemberPortal").then(m => ({ default: m.MyClubMembers })));
const MemberDocuments = lazy(() => import("./pages/MemberPortal").then(m => ({ default: m.MemberDocuments })));
function MemberDirectory() {
  const { w } = useWorkspace();
  return w?.role === "Club Member" ? <MyClubMembers /> : <Members directory />;
}
const MembershipApplications = lazy(
  () => import("./pages/MembershipApplications"),
);
const MembershipSettings = lazy(() => import("./pages/MembershipSettings"));
const MemberImports = lazy(() => import("./pages/MemberImports"));
const MembershipInsights = lazy(() => import("./pages/MembershipInsights"));
const LoginAnalytics = lazy(() => import("./pages/LoginAnalytics"));
const MembershipOperations = lazy(() => import("./pages/MembershipOperations"));
const JoinInvitation = lazy(() =>
  import("./pages/MembershipPublic").then((m) => ({
    default: m.JoinInvitation,
  })),
);
const VerifyMembershipCard = lazy(() =>
  import("./pages/MembershipPublic").then((m) => ({
    default: m.VerifyMembershipCard,
  })),
);
const ClubDirectory = lazy(() => import("./pages/GovernanceClubs"));
const ClubWorkspace = lazy(() =>
  import("./pages/GovernanceClubs").then((m) => ({ default: m.ClubWorkspace })),
);
const GovernanceDashboard = lazy(() =>
  import("./pages/GovernanceClubs").then((m) => ({
    default: m.GovernanceDashboard,
  })),
);
const LeadershipDirectory = lazy(() => import("./pages/LeadershipCenter"));
const LeadershipCalendar = lazy(() =>
  import("./pages/GovernanceLeadership").then((m) => ({
    default: m.LeadershipCalendar,
  })),
);
const LeadershipHandovers = lazy(() =>
  import("./pages/GovernanceLeadership").then((m) => ({
    default: m.LeadershipHandovers,
  })),
);
const CommitteeDirectory = lazy(() => import("./pages/GovernanceCommittees"));
const CommitteeWorkspace = lazy(() =>
  import("./pages/GovernanceCommittees").then((m) => ({
    default: m.CommitteeWorkspace,
  })),
);
const GovernanceApprovals = lazy(() => import("./pages/GovernanceApprovals"));
const GovernanceSettings = lazy(() => import("./pages/GovernanceSettings"));
const GovernanceDocuments = lazy(() => import("./pages/GovernanceDocuments"));
const GovernanceResolutions = lazy(() =>
  import("./pages/GovernanceDocuments").then((m) => ({
    default: m.GovernanceResolutions,
  })),
);
const Intelligence = lazy(() => import("./pages/Intelligence"));
const SearchLauncher = lazy(() =>
  import("./pages/Intelligence").then((m) => ({ default: m.SearchLauncher })),
);
const Finance = lazy(() => import("./pages/Finance"));
const Operations = lazy(() => import("./pages/Operations"));
const VerifyCertificate = lazy(() =>
  import("./pages/Operations").then((m) => ({ default: m.VerifyCertificate })),
);
const primaryNavigation = new Set(["home", "people", "networking", "leadership", "activities", "cards", "announcements", "communications", "certifications", "certification-management", "administration"]);
const DelegatedPositions = lazy(() => import("./pages/DelegatedPositions"));
const IciWorkspace = lazy(() => import("./pages/IciWorkspace"));
const CertifiedPeople = lazy(() => import("./pages/CertifiedPeople"));
const MyCertifications = lazy(() => import("./pages/CertifiedPeople").then(m=>({default:m.MyCertifications})));
const Certifications = lazy(() => import("./pages/Certifications"));
const Communications = lazy(() => import("./pages/Communications"));
const PresidentAnnouncements = lazy(() => import("./pages/PresidentAnnouncements"));
const AnnouncementBanner = lazy(() => import("./pages/PresidentAnnouncements").then(m => ({ default: m.AnnouncementBanner })));
const Events = lazy(() => import("./pages/Events"));
const EventWizard = lazy(() =>
  import("./pages/Events").then((m) => ({ default: m.EventWizard })),
);
const EventWorkspace = lazy(() => import("./pages/EventWorkspace"));
const MyEvents = lazy(() =>
  import("./pages/EventParticipation").then((m) => ({ default: m.MyEvents })),
);
const EventCheckin = lazy(() =>
  import("./pages/EventParticipation").then((m) => ({
    default: m.EventCheckin,
  })),
);
const EventSettings = lazy(() =>
  import("./pages/EventParticipation").then((m) => ({
    default: m.EventSettings,
  })),
);
const EventDashboard = lazy(() =>
  import("./pages/EventParticipation").then((m) => ({
    default: m.EventDashboard,
  })),
);
const PublicEvent = lazy(() =>
  import("./pages/EventParticipation").then((m) => ({
    default: m.PublicEvent,
  })),
);
const EventInvitation = lazy(() =>
  import("./pages/EventParticipation").then((m) => ({
    default: m.EventInvitation,
  })),
);
function WorkspaceHome() {
  return <RoleHome />;
}
export function Skeleton() {
  return (
    <div className="skeleton" aria-label="Loading content">
      <div />
      <div />
      <div />
    </div>
  );
}
export function ErrorBox({ error }: { error: unknown }) {
  const { t } = useLanguage();
  return error ? (
    <div role="alert" className="error">
      {t(error instanceof Error ? error.message : String(error))}
    </div>
  ) : null;
}
export function PageHeader({ eyebrow, title, description, children }: any) {
  const { t } = useLanguage();
  return (
    <div className="page-header">
      <div>
        <div className="eyebrow">IMPACT INTERNATIONAL{eyebrow ? " / " + eyebrow : ""}</div>
        <h1>{t(title || "")}</h1>
        <p>{t(description || "")}</p>
      </div>
      {children}
    </div>
  );
}
function Shell() {
  const { t, setLanguage } = useLanguage();
  const sidebarRef = useRef<HTMLElement>(null);
  const qc = useQueryClient(),
    nav = useNavigate(),
    location = useLocation();
  const membershipMode = ["/app/members","/app/directory","/app/imports","/app/approvals","/app/transfers","/app/membership-settings","/app/membership-insights","/app/organizations","/app/international","/app/national","/app/regions","/app/districts","/app/zones","/app/clubs","/app/leadership","/app/handovers","/app/committees"].some(p=>location.pathname.startsWith(p));
  const [moreOpen, setMoreOpen] = useState(false);
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(""),
    [error, setError] = useState<unknown>();
  useEffect(() => {
    setOpen(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);
  useEffect(() => {
    if (!open || !window.matchMedia("(max-width: 760px)").matches) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const controls = () => Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button, select, input, summary, [tabindex="0"]') || [])
      .filter(el => !el.hasAttribute("disabled") && el.getClientRects().length > 0);
    controls()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key !== "Tab") return;
      const all = controls(), first = all[0], last = all.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", keydown); previous?.focus(); };
  }, [open]);
  const me = useQuery({ queryKey: ["me"], queryFn: () => api("/auth/me") });
  useEffect(() => { if (me.data) setLanguage(me.data.locale || "en"); }, [me.data?.locale, setLanguage]);
  useEffect(() => {
    document.documentElement.dataset.theme = me.data?.theme || "light";
    return () => {
      document.documentElement.dataset.theme = "light";
    };
  }, [me.data?.theme]);
  const workspaces = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => api<Workspace[]>("/workspaces"),
    enabled: !!me.data,
  });
  const w = workspaces.data?.find(
    (x) => x.id === (active || me.data?.workspaceId),
  );
  const experience = useQuery<any>({
    queryKey: ["tenant-experience", w?.id],
    queryFn: () => api("/intelligence/branding/current"),
    enabled: !!w,
    staleTime: 30000,
  });
  const identity = experience.data?.identity;
  useEffect(() => {
    if (me.data && !me.data.workspaceId && !active && workspaces.data?.length) {
      const first = workspaces.data[0];
      api("/workspaces/" + first.id + "/activate", "POST").then(() => {
        setActive(first.id);
        qc.invalidateQueries({ queryKey: ["me"] });
      }).catch(setError);
    }
  }, [me.data?.workspaceId, active, workspaces.data, qc]);
  async function activate(id: string) {
    try {
      await api("/workspaces/" + id + "/activate", "POST");
      setActive(id);
      nav("/app");
      setOpen(false);
      qc.removeQueries({
        predicate: (q) => !["me", "workspaces"].includes(String(q.queryKey[0])),
      });
      setError(null);
    } catch (e) {
      setError(e);
    }
  }
  async function toggleTheme() {
    try {
      const theme = me.data.theme === "dark" ? "light" : "dark";
      await api("/users/profile", "PUT", {
        name: me.data.name,
        phone: me.data.phone,
        locale: me.data.locale || "en",
        timeZone: me.data.timeZone || "UTC",
        theme,
      });
      qc.setQueryData(["me"], { ...me.data, theme });
    } catch (e) {
      setError(e);
    }
  }
  async function signOut() {
    await api("/auth/logout", "POST");
    qc.clear();
    nav("/login");
  }
  const showLeadershipFinance = !w?.permissions.includes("ici.view") || w.permissions.some(permission =>
    ["finance.view", "finance.manage", "finance.reconcile", "finance.configure", "finance.post", "finance.approve", "finance.dues.reports"].includes(permission)
  );
  const canManageCertifications = !!w && (!!me.data?.platformAdmin || w.role === "National President");
  const canReviewCertifications = canManageCertifications || !!w && ["National Secretary", "National Treasurer"].includes(w.role);
  const visibleSections = navigationSections.map((section) => ({
    ...section,
    label: section.id === "certification-management" && !canManageCertifications ? "Certification register" : section.label,
    tabs: section.tabs.filter((tab) => (tab.to !== "/app/certified-people" || canReviewCertifications) &&
      (tab.to !== "/app/certifications" || canManageCertifications) &&
      (tab.to !== "/app/login-analytics" || !!me.data?.platformAdmin) &&
      (tab.to !== "/app/finance" || showLeadershipFinance) &&
      canOpenTab(tab, w?.permissions || [], experience.data?.disabledFeatures || []))
      .map(tab => tab.to === "/app/certified-people" && !canManageCertifications ? {...tab, label: "Certification register"} : tab),
  })).filter((section) => section.tabs.length > 0);
  const activeSection = visibleSections.find((section) =>
    section.tabs.some((tab) => matchesTab(location.pathname, tab.to)),
  );
  const groups = taskGroups(activeSection?.tabs || []);
  const activeGroup = groups.find(group => group.tabs.some(tab => matchesTab(location.pathname, tab.to)));
  const showDues = canOpenTab(duesTab, w?.permissions || [], experience.data?.disabledFeatures || []);
  const duesSelected = showDues && matchesTab(location.pathname, duesTab.to);
  const showPositions = !!w && (me.data?.platformAdmin ||
    w.permissions.includes("ici.view") && ["Association Super Admin", "Main Admin", "National President", "Regional President"].includes(w.role));
  const positionsSelected = location.pathname === "/app/leadership/manage-positions";
  const memberPhoneNav = w?.role === "Club Member";
  const phoneTabs = memberPhoneNav ? [
    { id: "home", to: "/app", label: "Home", icon: Home, selected: ["/app", "/app/", "/app/my-membership"].includes(location.pathname) },
    { id: "cards", to: "/app/my-id", label: "ID card", icon: CreditCard, selected: location.pathname === "/app/my-id" },
    { id: "activities", to: "/app/community", label: "Activity", icon: MessageCircle, selected: matchesTab(location.pathname, "/app/community") },
    { id: "people", to: "/app/my-club-members", label: "My club", icon: Users, selected: ["/app/my-club-members", "/app/directory"].includes(location.pathname) },
  ] : ["home", "people", ...(showDues ? ["dues"] : ["leadership"]), "activities"]
    .flatMap(id => {
      if (id === "dues") return [{ id, to: duesTab.to, label: "Dues", icon: Wallet, selected: duesSelected }];
      const section = visibleSections.find(candidate => candidate.id === id);
      return section ? [{ id, to: section.tabs[0].to, label: section.label, icon: section.icon,
        selected: !duesSelected && !positionsSelected && id === activeSection?.id }] : [];
    });
  const phoneMenuSelected = positionsSelected || (!duesSelected && !!activeSection && !phoneTabs.some(tab => tab.selected));
  useEffect(() => {
    if (activeSection && !duesSelected && !positionsSelected && !primaryNavigation.has(activeSection.id)) setMoreOpen(true);
  }, [activeSection?.id, duesSelected, positionsSelected]);
  if (me.isPending) return <Skeleton />;
  if (me.data && workspaces.isPending) return <Skeleton />;
  if (me.error) return <Navigate to="/login" replace />;
  return (
    <Context.Provider value={{ w, me: me.data }}>
      <div
        className={"app-shell unified-navigation" + (me.data.platformAdmin ? " platform-admin-shell" : "") + (membershipMode?" membership-shell":"") + (location.pathname.startsWith("/app/finance") ? " finance-mode" : "")}
        style={
          {
            "--brand-accent": impact.color,
          } as React.CSSProperties
        }
      >
        {open && <button className="navigation-backdrop icon-button" aria-label="Close navigation" onClick={() => setOpen(false)} />}
        <aside id="organization-navigation" ref={sidebarRef} className={open ? "sidebar open" : "sidebar"}>
          <button className="icon-button mobile-sidebar-close" aria-label="Close navigation menu" onClick={() => setOpen(false)}><X size={20} /></button>
          <Link to="/" className="brand">
            <TenantBrand identity={identity} />
            <span className="brand-dot" />
          </Link>
          <div className="sidebar-label">{t("YOUR ORGANIZATION")}</div>
          <div className="foundation-organization" aria-label="Your organization"><img src={impact.logo} alt="" width="38" height="38" /><strong>Impact International</strong></div>
          {workspaces.data && workspaces.data.length > 1 && <label className="foundation-scope-picker">Your role and unit<select aria-label="Active role and unit" value={active || me.data?.workspaceId || ""} onChange={e => activate(e.target.value)}>{workspaces.data.map(x => <option key={x.id} value={x.id}>{x.organization} · {[impactRole(x.role),x.portfolio,x.slot].filter(Boolean).join(" · ")}</option>)}</select></label>}
          {w && <div className="organization-context"><strong>{w.organization}</strong><span>{impactRole(w.role)}</span></div>}
          <div className="sidebar-label">{t("ORGANIZATION")}</div>
          <nav>
            {showDues && <Link to={duesTab.to} className={duesSelected ? "active" : undefined} aria-current={duesSelected ? "page" : undefined} onClick={() => setOpen(false)}>
              <Wallet size={19} />{t(duesTab.label)}
            </Link>}
            {visibleSections.filter(section => primaryNavigation.has(section.id)).map(section => {
              const Icon = section.icon;
              const selected = !duesSelected && !positionsSelected && activeSection?.id === section.id;
              return <Link key={section.id} to={section.tabs[0].to} className={selected ? "active" : undefined}
                aria-current={selected ? "page" : undefined} onClick={() => setOpen(false)}>
                <Icon size={19} />{t(section.label)}
              </Link>;
            })}
            {showPositions && <Link to="/app/leadership/manage-positions" className={positionsSelected ? "active" : undefined}
              aria-current={positionsSelected ? "page" : undefined} onClick={() => setOpen(false)}>
              <ShieldCheck size={19} />{t("Manage positions")}
            </Link>}
            <details className="sidebar-more" open={moreOpen || undefined} onToggle={event => setMoreOpen(event.currentTarget.open)}>
              <summary><Ellipsis size={19} />{t("More")}</summary>
              <div className="impact-sidebar-submenu">
                {visibleSections.filter(section => !primaryNavigation.has(section.id)).map(section => {
                  const Icon = section.icon;
                  const selected = !duesSelected && activeSection?.id === section.id;
                  return <Link key={section.id} to={section.tabs[0].to} className={selected ? "active" : undefined}
                    aria-current={selected ? "page" : undefined} onClick={() => setOpen(false)}>
                    <Icon size={16} />{t(section.label)}
                  </Link>;
                })}
                {location.pathname.startsWith("/app/finance") && visibleSections.some(section => section.id === "tools") &&
                  financeMenu.filter(([path]) => !path || w?.permissions.some(permission => ["finance.view", "finance.manage", "finance.reconcile", "finance.configure", "finance.post", "finance.approve"].includes(permission))).map(([path, label]) => {
                    const to = "/app/finance" + (path ? "/" + path : "");
                    return <Link key={to} to={to} className={location.pathname === to ? "active" : undefined}
                      onClick={() => setOpen(false)}>{label}</Link>;
                  })}
              </div>
            </details>
          </nav>
          {open && <div className="mobile-account-actions"><LanguagePicker persist /><button className="secondary" onClick={toggleTheme}><Moon size={17} />{me.data.theme === "dark" ? "Light theme" : "Dark theme"}</button><button className="secondary" onClick={signOut}><LogOut size={17} />Sign out</button></div>}
          <div className="sidebar-bottom">
            <div className="help-card">
              <span className="gold-dot" />
              Together, we create impact
              <p>
                Training. Business.
                <br />
                Service. Leadership.
              </p>
            </div>
            <Link to="/app/profile" className="profile-mini">
              <span className="avatar">{me.data.name[0]}</span>
              <span>
                <b>{me.data.name}</b>
                <small>{impactRole(w?.role)}</small>
              </span>
              <Settings size={16} />
            </Link>
          </div>
        </aside>
        <div className="main-column">
          <header className="topbar">
            <button
              className="icon-button mobile-menu"
              aria-label="Toggle menu"
              aria-expanded={open}
              aria-controls="organization-navigation"
              onClick={() => setOpen(!open)}
            >
              <Menu />
            </button>
            <div className="top-crumb">
              Impact International <span>/</span> <b>{w ? [w.organization, w.organizationType].filter(Boolean).join(" · ") : "Your account"}</b>
            </div>
            <Link className="mobile-workspace-title" to="/app" onClick={() => setOpen(false)}>
              <img src={impact.logo} alt="" width="32" height="32"/>
              <span><strong>Impact International</strong>{w && <small>{w.organization === "Impact International" ? impactRole(w.role) : w.organization}</small>}</span>
            </Link>
            <div className="top-actions">
              <LanguagePicker persist />
              <Suspense fallback={null}>
                <SearchLauncher />
              </Suspense>
              {me.data.platformAdmin && <Link className="icon-button platform-priority-bell" aria-label="Open administrative priorities" to="/app/governance"><Bell size={19} /></Link>}
              <span className="environment">
                <i />
                {me.data.platformAdmin ? "Platform Administration" : "Impact International"}
              </span>
              <Link
                aria-label="Profile and security"
                to="/app/profile"
                className="avatar small"
              >
                {me.data.name[0]}
              </Link>
              <button
                className="icon-button"
                aria-label={
                  me.data.theme === "dark"
                    ? "Switch to light theme"
                    : "Switch to dark theme"
                }
                onClick={toggleTheme}
              >
                {me.data.theme === "dark" ? (
                  <Sun size={18} />
                ) : (
                  <Moon size={18} />
                )}
              </button>
              <button
                className="icon-button"
                aria-label="Sign out"
                onClick={signOut}
              >
                <LogOut size={18} />
              </button>
            </div>
          </header>
          <main>
            <ImpactPageContext />
            <ErrorBox error={error} />
            {location.pathname !== "/app/announcements" && <Suspense fallback={null}><AnnouncementBanner /></Suspense>}
            {!w &&
            ![
              "/app/my-certifications",
              "/app/profile",
              "/app/my-membership",
              "/app/my-club-members",
              "/app/member-documents",
              "/app/my-id",
              "/app/events",
              "/app/my-events",
              "/app/apply",
              "/app/members/",
            ].some((p) => location.pathname.startsWith(p)) ? (
              <div className="welcome-select">
                <Globe2 size={48} />
                <h1>Find your place. Make an impact.</h1>
                <p>
                  Your Impact International role will be selected automatically. If you are new, apply to an Impact club.
                </p>
                {workspaces.data?.length === 0 && (
                  <p>
                    Your account is ready. Apply to a club or accept an
                    invitation to start your membership journey.
                  </p>
                )}
                <Link className="button" to="/app/apply">
                  Find a club and apply →
                </Link>
                <Link className="button" to="/app/my-certifications">Join the learning & certification portal →</Link>
                <Link className="panel-link" to="/app/my-membership">
                  Open my membership portal →
                </Link>

              </div>
            ) : (
              <Suspense fallback={<Skeleton />}>
                {activeSection && !location.pathname.startsWith("/app/finance") && <section className="section-navigation" aria-label={t(activeSection.label)}>
                  <div className="section-navigation-heading">{t(activeSection.label)}</div>
                  {groups.length > 1 && <nav aria-label={`${t(activeSection.label)} tabs`} className="section-tabs">
                    {groups.map(group => <Link key={group.id} to={group.tabs[0].to}
                      className={activeGroup?.id === group.id ? "active" : undefined}
                      aria-current={activeGroup?.id === group.id ? "true" : undefined}>{t(group.label)}</Link>)}
                  </nav>}
                  {activeGroup && activeGroup.tabs.length > 1 && <nav aria-label={`${activeGroup.label} tools`} className="section-tools">
                    {activeGroup.tabs.map(tab => <Link key={tab.to} to={tab.to}
                      className={matchesTab(location.pathname, tab.to) ? "active" : undefined}
                      aria-current={matchesTab(location.pathname, tab.to) ? "page" : undefined}>{t(tab.label)}</Link>)}
                  </nav>}
                  {activeGroup && activeGroup.tabs.length > 1 && <label className="tool-picker mobile-tool-picker"><span>View</span><select aria-label={`${activeGroup.label} view`} value={activeGroup.tabs.find(tab => matchesTab(location.pathname, tab.to))?.to || activeGroup.tabs[0].to} onChange={e => nav(e.target.value)}>{activeGroup.tabs.map(tab => <option key={tab.to} value={tab.to}>{t(tab.label)}</option>)}</select></label>}
                </section>}
                <Outlet key={w?.id} />
              </Suspense>
            )}
          </main>
          <nav className="mobile-bottom-nav" aria-label="Main navigation">
            {phoneTabs.map(({ id, to, label, icon: Icon, selected }) =>
              <Link key={id} to={to} className={selected ? "active" : undefined} aria-current={selected ? "page" : undefined}><i><Icon size={20} aria-hidden="true"/></i><span>{t(label)}</span></Link>
            )}
            <button onClick={() => setOpen(true)} aria-expanded={open} aria-controls="organization-navigation" className={phoneMenuSelected ? "secondary active" : "secondary"}><i><Ellipsis size={22} aria-hidden="true"/></i><span>{t("More")}</span></button>
          </nav>
          <SiteFooter />
        </div>
      </div>
    </Context.Provider>
  );
}
export function Provision(_props: any) {
  return <p className="privacy-notice">Impact International is your organization. Add clubs and organizational units from Impact structure.</p>;
}
function Landing() {
  return (
    <div className="landing">
      <header>
        <Link className="brand" to="/">
          <TenantBrand />
        </Link>
        <nav>
          <a href="#about-impact">About Impact</a><a href="#possibilities">Our focus</a>
          <Link to="/login">Sign in</Link>
          <Link className="button" to="/signup">
            Get started <ArrowUpRight size={16} />
          </Link>
        </nav>
      </header>
      <section className="landing-hero impact-home-hero">
        <div className="impact-home-copy">
        <div className="eyebrow">WELCOME TO IMPACT INTERNATIONAL</div>
        <h1>
          Learn. Lead.
          <br />
          <em>Create impact.</em>
        </h1>
        <p>
          Impact International brings people together through training,
          business, service, and leadership.
          <br />
          Connect with your community and turn your potential into action.
        </p>
        <div className="hero-actions">
          <Link className="button" to="/signup">
            Join Impact International <ArrowUpRight size={17} />
          </Link>
          <Link to="/#about-impact">
            Explore Impact International →
          </Link>
        </div>
        </div>
        <figure className="impact-home-emblem">
          <img src="/brand/impact-logo.webp" alt="Impact International official logo" width="360" height="360" />
        </figure>
      </section>
      <section id="possibilities" className="landing-features">
        {[
          ["01", "Training", "Build communication, life skills, and confidence through a progressive learning journey from Speaker to Coach."],
          ["02", "Business", "Connect through the Impact Business Network, share expertise, and find opportunities for professional growth."],
          ["03", "Service", "Support communities through student welfare, youth guidance, and local service initiatives."],
          ["04", "Leadership", "Develop as a community leader, with opportunities to contribute from local clubs to national roles."],
        ].map(([n, t, d]) => (
          <article key={n}>
            <span>{n}</span>
            <h2>{t}</h2>
            <p>{d}</p>
          </article>
        ))}
      </section>
      <section id="about-impact" className="impact-about">
        <div className="impact-about-heading"><div className="eyebrow">OUR PURPOSE</div><h2>Opportunity. Growth. Community.</h2><p>Based in Hyderabad, Impact International grew from Impact Foundation to support personal and professional development through training, business, service, and leadership.</p></div>
        <div className="impact-founder">
          <img src="/brand/gampa-nageshwer-rao.webp" alt="Gampa Nageshwer Rao, founder of Impact International" width="800" height="800" loading="lazy" />
          <div><div className="eyebrow">MEET OUR FOUNDER</div><h2>Gampa Nageshwer Rao</h2><p className="impact-founder-role">Founder, Impact International</p><p>His vision brings people together to develop their abilities, learn practical skills, and create positive change in their communities.</p><div className="impact-purpose"><div><h3>Our vision</h3><p>A knowledgeable speaker in every home and dedicated trainers serving every village, contributing to a harmonious and prosperous India.</p></div><div><h3>Our mission</h3><p>Help younger generations develop life skills and soft skills so they can contribute responsibly to society.</p></div></div><a href="https://impactinternational.in/about-us/" target="_blank" rel="noopener noreferrer">Explore our story →</a></div>
        </div>
        <figure className="impact-community"><img src="/brand/impact-community.webp" alt="Community gathering featured on the Impact International website" width="1600" height="1068" loading="lazy" /><figcaption>Learning together. Growing together. Creating impact.</figcaption></figure>
        <p><a href="https://impactinternational.in/" target="_blank" rel="noopener noreferrer">Visit our official website ↗</a></p>
      </section>
    </div>
  );
}

function PublicPageLayout() {
  return (
    <div className="public-page-layout">
      <div className="public-page-content"><Outlet /></div>
      <SiteFooter />
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<Skeleton />}>
      <ImpactDocumentTitle />
      <Routes>
        <Route element={<PublicPageLayout />}>
        <Route path="/verify/id/:token" element={<IdVerification />} />
        <Route
          path="/verify/certificates/:token"
          element={<VerifyCertificate />}
        />
        <Route path="/activity-certificate/:token" element={<PublicActivityCertificate />} />
        <Route path="/activities/:tenantId" element={<PublicActivities />} />
        <Route path="/activities/:tenantId/:postId" element={<PublicActivities />} />
        <Route path="/event/:id" element={<PublicEvent />} />
        <Route path="/event-invitation" element={<EventInvitation />} />
        <Route path="/" element={<Auth mode="login" />} />
        <Route path="/about" element={<Landing />} />
        <Route path="/join" element={<JoinInvitation />} />
        <Route path="/verify" element={<VerifyMembershipCard />} />
        <Route path="/request-organization" element={<RequestOrganization />} />
        {[
          "login",
          "signup",
          "forgot-password",
          "resend-verification",
          "complete",
        ].map((p) => (
          <Route key={p} path={"/" + p} element={<Auth mode={p} />} />
        ))}
        </Route>
        <Route path="/app" element={<Shell />}>
          <Route index element={<WorkspaceHome />} />
          <Route path="platform-dashboard" element={<PlatformAdminDashboard />} />
          <Route path="members" element={<Members />} />
          <Route path="directory" element={<MemberDirectory />} />
          <Route path="networking/*" element={<Networking />} />
          <Route path="community/*" element={<Community />} />
          <Route path="members/:id" element={<MemberProfile />} />
          <Route path="people/:personId" element={<PersonMemberProfile />} />
          <Route path="my-membership" element={<MemberPortal />} />
          <Route path="my-club-members" element={<MyClubMembers />} />
          <Route path="member-documents" element={<MemberDocuments />} />
          <Route path="apply" element={<MembershipApplications />} />
          <Route path="approvals" element={<MembershipApplications review />} />
          <Route path="imports" element={<MemberImports />} />
          <Route path="membership-insights" element={<MembershipInsights />} />
          <Route path="login-analytics" element={<LoginAnalytics />} />
          <Route path="membership-insights/:workspace" element={<MembershipInsights />} />
          <Route path="membership-settings" element={<MembershipSettings />} />
          <Route path="membership-alerts" element={<MembershipAlerts />} />
          <Route path="transfers" element={<MembershipOperations />} />
          <Route path="organizations" element={<OrganizationIntelligence />} />
          <Route path="international" element={<Organizations international />} />
          <Route path="national" element={<Organizations kind="National" />} />
          <Route path="regions" element={<Organizations kind="Region" />} />
          <Route path="districts" element={<Navigate to="/app/regions" replace />} />
          <Route path="zones" element={<Navigate to="/app/regions" replace />} />
          <Route path="intelligence/*" element={<Intelligence />} />
          <Route path="id-cards/*" element={<IdCards />} />
          <Route path="my-id" element={<MyIdCard />} />
          <Route path="finance/*" element={<Finance />} />
          <Route path="operations/*" element={<Operations />} />
          <Route path="ici" element={<IciWorkspace />} />
          <Route path="leadership/manage-positions" element={<DelegatedPositions />} />
          <Route path="certified-people" element={<CertifiedPeople />} />
          <Route path="my-certifications" element={<MyCertifications />} />
          <Route path="certifications" element={<Certifications />} />
          <Route path="communications/*" element={<Communications />} />
          <Route path="announcements" element={<PresidentAnnouncements />} />
          <Route path="events" element={<Events />} />
          <Route path="events/new" element={<EventWizard />} />
          <Route path="events/:id" element={<EventWorkspace />} />
          <Route path="events/:id/checkin" element={<EventCheckin />} />
          <Route path="my-events" element={<MyEvents />} />
          <Route path="event-settings" element={<EventSettings />} />
          <Route path="event-intelligence" element={<EventDashboard />} />
          <Route path="clubs" element={<Organizations kind="Club" />} />
          <Route path="clubs/directory" element={<ClubDirectory />} />
          <Route path="clubs/:id" element={<ClubWorkspace />} />
          <Route path="club-administration" element={<GovernanceDashboard />} />
          <Route path="leadership" element={<LeadershipDirectory />} />
          <Route path="leadership/:workspace" element={<LeadershipDirectory />} />
          <Route path="leadership-calendar" element={<LeadershipCalendar />} />
          <Route path="handovers" element={<LeadershipHandovers />} />
          <Route path="committees" element={<CommitteeDirectory />} />
          <Route path="committees/:id" element={<CommitteeWorkspace />} />
          <Route path="governance" element={<GovernanceApprovals />} />
          <Route path="governance-settings" element={<GovernanceSettings />} />
          <Route
            path="governance-documents"
            element={<GovernanceDocuments />}
          />
          <Route path="resolutions" element={<GovernanceResolutions />} />
          <Route path="foundation-overview" element={<Dashboard />} />
          <Route path="administration" element={<Administration />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="audit" element={<Audit />} />
          <Route path="profile" element={<Profile />} />
        </Route>
        <Route element={<PublicPageLayout />}>
        <Route
          path="*"
          element={
            <div className="auth-wrap">
              <Link className="brand" to="/"><TenantBrand /></Link>
              <h1>Page not found</h1>
              <p>This page is not available in the Impact International portal.</p>
              <Link to="/app">Open your Impact dashboard</Link>
            </div>
          }
        />
        </Route>
      </Routes>
    </Suspense>
  );
}
