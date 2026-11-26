import "./PlatformAdminDashboard.css";

export default function DashboardBanner({ title, role, description }: {
  title: string;
  role: string;
  description: string;
}) {
  return (
    <section className="pi-banner">
      <div className="pi-globe" aria-hidden="true">◎</div>
      <img src="/brand/impact-logo.webp" alt="Impact International logo" />
      <div>
        <small>IMPACT INTERNATIONAL · {role.toUpperCase()}</small>
        <h1>{title} <em>Dashboard</em></h1>
        <p>{description}</p>
      </div>
      <aside>Training<br />Business<br />Service<br />Leadership</aside>
    </section>
  );
}
