import {MemberCertifications} from "./Certifications";
import PageSections from '../PageSections';
import {MemberAchievements} from "./Operations";
import {OwnLeadership} from "../GovernanceUI";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CreditCard,
  ArrowUpRight,
  ShieldCheck,
  Building2,
  Download,
  Plus,
  UserRound,
  CalendarDays,
  MessageCircle,
  BriefcaseBusiness,
  Users,
} from "lucide-react";
import { api, apiForm } from "../api";
import { PageHeader, Skeleton, ErrorBox, useWorkspace } from "../App";
import {
  MemberStatus,
  MemberDrawer,
  PersonEditor,
  PrivacyEditor,
} from "../MemberComponents";
import { TransferForm } from "./MemberProfile";
import "./MemberPortal.css";

function useMemberCardAvailability(membershipId?: string) {
  return useQuery<{canDownload: boolean; reason: string}>({
    queryKey: ["my-card-availability", membershipId],
    queryFn: () => api("/my/id-card/availability?" + new URLSearchParams({ membershipId: membershipId! })),
    enabled: !!membershipId,
  });
}

function ClubMemberShortcuts({ membershipId }: { membershipId?: string }) {
  const { w } = useWorkspace();
  const card = useMemberCardAvailability(membershipId);
  const networking = useQuery<{eligible: boolean}>({
    queryKey: ["community-growth", w?.id, "/networking/me"],
    queryFn: () => api("/networking/me"),
    enabled: !!w,
  });
  return (
    <section className="member-quick-actions" aria-label="Club member shortcuts">
      {card.data?.canDownload ? (
        <a className="button" href={"/api/v1/my/id-card/download-latest?" + new URLSearchParams({ membershipId: membershipId! })} download>
          <Download size={18} /> Download ID card
        </a>
      ) : (
        <Link className="button" to="/app/my-id"><CreditCard size={18} /> My ID card</Link>
      )}
      <Link className="button secondary" to="/app/community"><MessageCircle size={18} /> Club activity</Link>
      <Link className="button secondary" to="/app/my-club-members"><Users size={18} /> My club members</Link>
      <Link className="button secondary" to={networking.data?.eligible ? "/app/community/opportunities?compose=1" : "/app/community/opportunities"}>
        <BriefcaseBusiness size={18} /> {networking.data?.eligible ? "Post a requirement" : "Business opportunities"}
      </Link>
    </section>
  );
}
export function MemberDocuments() {
  const { w, me } = useWorkspace();
  const qc = useQueryClient();
  const key = ["member-documents", w?.id, me?.id];
  const q = useQuery({ queryKey: key, queryFn: () => api("/membership/documents") });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [published, setPublished] = useState(false);
  return <>
    <PageHeader title="Member documents" description="Read the oath, Code of Conduct, and official membership policies." />
    <section className="panel">
      <ErrorBox error={q.error} />
      {q.isPending ? <Skeleton /> : q.data?.items.length ?
        <ul>{q.data.items.map((document: { id: string; title: string; kind: string }) =>
          <li key={document.id}><a href={"/api/v1/membership/documents/" + document.id}>{document.title}</a> · {document.kind}</li>
        )}</ul> : !q.error && <p>No member documents have been published.</p>}
    </section>
    {w && (me?.platformAdmin || w.role === "National President") && <section className="panel">
      <h2>Publish a document</h2>
      <p>All members in this association can download a published document.</p>
      <ErrorBox error={error} />
      {published && <p role="status">Document published.</p>}
      <form className="form-stack" onSubmit={async e => {
        e.preventDefault();
        const form = e.currentTarget;
        setBusy(true);
        setError(null);
        setPublished(false);
        try {
          await apiForm("/membership/documents", new FormData(form));
          form.reset();
          setPublished(true);
          await qc.invalidateQueries({ queryKey: key });
        } catch (failure) {
          setError(failure);
        } finally {
          setBusy(false);
        }
      }}>
        <label>Title<input name="title" required maxLength={200} /></label>
        <label>Category<select name="kind">{["Oath taking", "Code of Conduct", "Policy", "Other"].map(kind => <option key={kind}>{kind}</option>)}</select></label>
        <label>PDF up to 5 MB<input required type="file" name="file" accept="application/pdf,.pdf" /></label>
        <button disabled={busy}>{busy ? "Publishing…" : "Publish to members"}</button>
      </form>
    </section>}
  </>;
}
export function MyClubMembers() {
  const { me, w } = useWorkspace();
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ["my-club-members", me?.id, w?.id, page],
    queryFn: () => api("/membership/my-club-members?page=" + page),
  });
  return <>
    <PageHeader title="My club members" description="Names of active members in your clubs." />
    <section className="panel">
      <ErrorBox error={q.error} />
      {q.isPending ? <Skeleton /> : q.data?.names.length ?
        <ul>{q.data.names.map((name: string, index: number) => <li key={index}>{name}</li>)}</ul> :
        !q.error && <p>No other active club members to display.</p>}
      <button disabled={page === 1 || q.isPending} onClick={() => setPage(page - 1)}>Previous</button>{" "}
      <button disabled={!q.data?.hasMore || q.isPending} onClick={() => setPage(page + 1)}>Next</button>
    </section>
  </>;
}
export default function MemberPortal() {
  const { me, w } = useWorkspace(),
    qc = useQueryClient();
  const [drawer, setDrawer] = useState(""),
    [chosen, setChosen] = useState(""),
    [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const q = useQuery({
    queryKey: ["my-membership"],
    queryFn: () => api("/membership/me"),
  });
  function refresh() {
    qc.invalidateQueries({ queryKey: ["networking"] });
    qc.invalidateQueries({ queryKey: ["my-membership"] });
    qc.invalidateQueries({ queryKey: ["member-profile"] });
    qc.invalidateQueries({ queryKey: ["workspaces"] });
  }
  if (q.isPending) return <Skeleton />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data,
    p = d.profile,
    m =
      d.memberships.find((x: any) => x.id === chosen) ||
      d.memberships.find((x: any) => x.clubId === w?.orgId && x.status === "Active") ||
      d.memberships.find((x: any) => x.status === "Active") ||
      d.memberships[0],
    contact = d.clubContacts?.find((c: any) => c.id === m?.clubId);
  const completion = p
    ? Math.round(
        ([
          !!p.legalName,
          !!p.displayName,
          !!p.contacts?.length,
          !!p.addresses?.some((a: any) => a.country),
          !!p.addresses?.some((a: any) => a.city),
        ].filter(Boolean).length /
          5) *
          100,
      )
    : 0;
  return (
    <>
      <PageHeader
        eyebrow="YOUR COMMUNITY. YOUR IMPACT."
        title={"Hello, " + me.name.split(" ")[0] + "."}
        description="Your home for Impact International membership, digital identity, and club connections."
      >
        <Link className="button secondary" to="/app/apply">
          <Plus size={14} />
          Find another club
        </Link>
        {w?.permissions.includes("directory.view") && <Link className="button secondary" to="/app/announcements">Announcements</Link>}
        {w?.permissions.includes("networking.view") && <Link className="button secondary" to="/app/networking">Search member network</Link>}
      </PageHeader>
      {w?.role === "Club Member" && <ClubMemberShortcuts membershipId={m?.id} />}
      <ErrorBox error={error} />
      {message && (
        <div className="success" role="status">
          {message}
        </div>
      )}
      {d.linkRequests?.some((r: any) => r.status === "Pending") && (
        <div className="privacy-notice">
          <ShieldCheck size={20} />
          Your existing membership account link is awaiting an officer’s
          identity review. Creating another person profile now would prevent
          that link.
        </div>
      )}
      <div className="portal-layout">
        <div><PageSections id="member-home" perPage={1}>
          <section className="panel portal-identity">
            <div className="section-heading">
              <div>
                <div className="eyebrow">BELONGING, MADE VISIBLE</div>
                <h2>Your digital membership</h2>
              </div>
              <CreditCard size={24} />
            </div>
            {m ? (
              <>
                <select
                  aria-label="Select my membership"
                  value={m.id}
                  onChange={(e) => setChosen(e.target.value)}
                >
                  {d.memberships.map((x: any) => (
                    <option key={x.id} value={x.id}>
                      {x.club} · {x.category} · {x.status}
                    </option>
                  ))}
                </select>
                <DigitalIdentity membership={m} />
                <div className="context-row">
                  <span>Current club</span>
                  <b>{m.club}</b>
                </div>
                <div className="context-row">
                  <span>Category</span>
                  <b>{m.category}</b>
                </div>
                <div className="context-row">
                  <span>Status</span>
                  <MemberStatus status={m.status} />
                </div>
                <div className="header-actions spaced">
                  <Link
                    className="button secondary"
                    to={"/app/members/" + m.id}
                  >
                    My complete profile <ArrowUpRight size={15} />
                  </Link>
                  {m.status === "Active" && (
                    <button
                      className="text-button"
                      onClick={() => setDrawer("transfer")}
                    >
                      Request transfer →
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="portal-empty">
                <Building2 size={40} />
                <h2>Your next chapter starts with a community.</h2>
                <p>
                  Apply to a club and follow your approval journey. Your digital
                  identity becomes available when membership is activated.
                </p>
                <Link className="button" to="/app/apply">
                  Find a club <ArrowUpRight size={15} />
                </Link>
              </div>
            )}
          </section>
          <section className="panel spaced">
            <div className="section-heading">
              <div>
                <h2>Your membership journey</h2>
                <p>
                  Current and previous affiliations remain part of the same
                  person’s story.
                </p>
              </div>
            </div>
            {d.memberships.map((x: any) => (
              <Link
                className="affiliation-row"
                key={x.id}
                to={"/app/members/" + x.id}
              >
                <div>
                  <b>{x.club}</b>
                  <small>
                    {x.number} · Joined{" "}
                    {new Date(x.joinedAt).toLocaleDateString()}
                  </small>
                </div>
                <MemberStatus status={x.status} />
              </Link>
            ))}
            {d.applications.map((a: any) => (
              <div className="affiliation-row" key={a.id}>
                <div>
                  <b>{a.club}</b>
                  <small>Membership application</small>
                </div>
                <MemberStatus status={a.status} />
                <Link className="text-button" to="/app/apply">
                  Track application →
                </Link>
              </div>
            ))}
            {d.transfers.map((t: any) => (
              <div className="affiliation-row" key={t.id}>
                <div>
                  <b>Transfer · {t.status}</b>
                  <small>{t.reason}</small>
                </div>
                <span>{new Date(t.effectiveAt).toLocaleDateString()}</span>
                {[
                  "PendingSource",
                  "PendingDestination",
                  "PendingVicePresidentSource", "PendingVicePresidentDestination",
                  "PendingAssociation",
                  "Scheduled",
                  "Blocked",
                ].includes(t.status) && (
                  <button
                    className="text-button"
                    onClick={async () => {
                      try {
                        await api(
                          "/membership/transfers/" + t.id + "/cancel",
                          "POST",
                          { version: t.version },
                        );
                        refresh();
                      } catch (e) {
                        setError(e);
                      }
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            ))}
          </section>
          <section className="panel spaced">
            <h2>Recent notifications</h2>
            {d.notifications.length ? (
              d.notifications.map((n: any) => (
                <div className="notification-item" key={n.id}>
                  <span className="activity-dot" />
                  <div>
                    <b>{n.subject}</b>
                    <p>{n.body}</p>
                    <small>Email delivery: {n.status}</small>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty">
                Your transactional membership updates will appear here.
              </div>
            )}
          </section>
        </PageSections></div>
        <aside>
          <section className="panel">
            <div className="section-heading">
              <h2>Your profile</h2>
              <UserRound size={19} />
            </div>
            <div className="completion-ring">
              <strong>{completion}%</strong>
              <span>basic profile complete</span>
            </div>
            <div className="progress-track">
              <span style={{ width: completion + "%" }} />
            </div>
            <p>
              Based on name, preferred name, a contact, country and city.
              Sensitive optional details never affect this score.
            </p>
            <button
              className="secondary full-width"
              disabled={d.linkRequests?.some(
                (r: any) => r.status === "Pending",
              )}
              onClick={() => setDrawer("profile")}
            >
              {p ? "Edit personal profile" : "Create member profile"}
            </button>
            <button
              className="text-button full-width spaced"
              disabled={!p}
              onClick={() => setDrawer("privacy")}
            >
              <ShieldCheck size={14} />
              Privacy & preferences
            </button>
          </section>
          <section className="panel spaced">
            {d.memberships.filter((m:any)=>m.status==='Active').slice(0,1).map((m:any)=><MemberAchievements key={m.id} id={m.id}/>)}<OwnLeadership/><MemberCertifications/><h2>Application access roles</h2>
            {p?.roles?.length ? (
              p.roles.map((r: any, i: number) => (
                <div className="context-row" key={i}>
                  <span>{r.organization}</span>
                  <b>{r.role}</b>
                </div>
              ))
            ) : (
              <p>
                No organizational offices are currently linked to this identity.
              </p>
            )}
          </section>
          <section className="panel spaced">
            <h2>Your club administration</h2>
            {contact?.email ? (
              <a className="panel-link" href={"mailto:" + contact.email}>
                Contact club administration <ArrowUpRight size={14} />
              </a>
            ) : (
              <p>
                No club administration email is configured for this membership
                yet.
              </p>
            )}
            {contact?.phone && (
              <a href={"tel:" + contact.phone}>{contact.phone}</a>
            )}
            {m?.status === "Active" && (!m.endsAt || new Date(m.endsAt) > new Date()) &&
              <ClubMembers key={m.clubId} clubId={m.clubId} />}
            {w?.permissions.includes("directory.view") && (
              <Link className="panel-link spaced" to="/app/directory">
                Browse authorized directory →
              </Link>
            )}
          </section>
          <section className="panel spaced upcoming-card">
            <CalendarDays size={21} />
            <h3>More ways to connect</h3>
            <p>
              Discover club events, respond to invitations and find your
              digital event passes.
            </p>
            <Link to={w?.permissions.includes('events.view')?'/app/events':'/app/my-events'}>Explore events →</Link>
          </section>
        </aside>
      </div>
      {d.contactRequests.length > 0 && (
        <section className="panel spaced">
          <h2>Contact requests</h2>
          {d.contactRequests.map((r: any) => (
            <ContactResponse key={r.id} request={r} onDone={refresh} />
          ))}
        </section>
      )}
      {drawer && (
        <MemberDrawer
          title={
            drawer === "profile"
              ? "Your personal profile"
              : drawer === "privacy"
                ? "Your privacy choices"
                : "Request a membership transfer"
          }
          onClose={() => setDrawer("")}
        >
          <ErrorBox error={error} />
          {drawer === "profile" ? (
            <PersonEditor
              selfService
              person={p || { name: me.name }}
              busy={busy}
              onCancel={() => setDrawer("")}
              onSave={async (person: any) => {
                setBusy(true);
                try {
                  if (!p) {
                    const created = await api("/persons/me", "POST", {});
                    person.version = created.version;
                  }
                  await api("/persons/me", "PUT", person);
                  refresh();
                  setDrawer("");
                  setMessage("Your member profile was saved.");
                } catch (e) {
                  setError(e);
                } finally {
                  setBusy(false);
                }
              }}
            />
          ) : drawer === "privacy" ? (
            <PrivacyEditor
              privacy={p?.privacy}
              busy={busy}
              onSave={async (v: any) => {
                setBusy(true);
                try {
                  await api("/persons/me/privacy", "PUT", v);
                  refresh();
                  setDrawer("");
                  setMessage("Privacy choices updated.");
                } catch (e) {
                  setError(e);
                } finally {
                  setBusy(false);
                }
              }}
            />
          ) : (
            <TransferForm
              membership={m}
              onDone={() => {
                setDrawer("");
                refresh();
                setMessage(
                  "Transfer request submitted for the required reviews.",
                );
              }}
            />
          )}
        </MemberDrawer>
      )}
    </>
  );
}
function DigitalIdentity({ membership: m }: any) {
  const qc = useQueryClient();
  const [error, setError] = useState<unknown>();
  const cards = useQuery({
    queryKey: ["my-cards", m.id],
    queryFn: () => api("/members/" + m.id + "/cards"),
  });
  const availability = useMemberCardAvailability(m.id);
  const valid =
      m.status === "Active" && (!m.endsAt || new Date(m.endsAt) > new Date()),
    card = cards.data?.find((c: any) => !c.revokedAt);
  return (
    <div className="digital-identity">
      <ErrorBox error={error || cards.error || availability.error} />
      {availability.data?.reason && <p role="status">{availability.data.reason}</p>}
      {valid && card ? (
        <>
          <img
            className="digital-card-preview"
            src={"/api/v1/members/" + m.id + "/card?v=" + card.id}
            alt={"Digital membership card for " + m.name}
          />
          <div className="header-actions">
            {availability.data?.canDownload && <a
              className="button secondary"
              href={"/api/v1/my/id-card/download-latest?membershipId=" + m.id}
              download
            >
              <Download size={14} />
              Download ID card (PDF)
            </a>}
            <button
              className="text-button"
              onClick={async () => {
                if (
                  !window.confirm(
                    "Revoke this digital card? The current verification QR will stop validating.",
                  )
                )
                  return;
                try {
                  await api(
                    "/membership/cards/" + card.id + "/revoke",
                    "POST",
                    {},
                  );
                  qc.invalidateQueries({ queryKey: ["my-cards", m.id] });
                  qc.invalidateQueries({ queryKey: ["my-card-availability", m.id] });
                } catch (e) {
                  setError(e);
                }
              }}
            >
              Revoke QR
            </button>
          </div>
        </>
      ) : (
        <div className="empty">
          <CreditCard size={38} />
          <h3>
            {valid
              ? "No current digital card"
              : "Membership is not currently valid"}
          </h3>
          <p>
            {valid
              ? "You can reissue your membership identity with a new opaque verification code."
              : "Your identity and membership history remain available. Contact your club about the current status."}
          </p>
          {valid && (
            <button
              className="secondary"
              onClick={async () => {
                try {
                  await api("/members/" + m.id + "/cards/reissue", "POST", {
                    version: m.version,
                  });
                  qc.invalidateQueries({ queryKey: ["my-cards", m.id] });
                  qc.invalidateQueries({ queryKey: ["my-card-availability", m.id] });
                } catch (e) {
                  setError(e);
                }
              }}
            >
              Reissue digital identity
            </button>
          )}
        </div>
      )}
    </div>
  );
}
function ContactResponse({ request: r, onDone }: any) {
  const [reply, setReply] = useState(""),
    [error, setError] = useState<unknown>();
  return (
    <div className="contact-response">
      <div>
        <b>{r.requester}</b>
        <p>{r.message}</p>
        <MemberStatus status={r.status} />
      </div>
      {r.status === "Pending" && (
        <form
          className="form-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api(
                "/membership/contact-requests/" + r.id + "/respond",
                "POST",
                { status: "Accepted", reply },
              );
              onDone();
            } catch (e) {
              setError(e);
            }
          }}
        >
          <label>
            Your reply (share contact information only if you choose)
            <textarea
              required
              maxLength={1000}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
          </label>
          <ErrorBox error={error} />
          <div className="header-actions">
            <button>Accept & send reply</button>
            <button
              type="button"
              className="secondary"
              onClick={async () => {
                try {
                  await api(
                    "/membership/contact-requests/" + r.id + "/respond",
                    "POST",
                    { status: "Declined" },
                  );
                  onDone();
                } catch (e) {
                  setError(e);
                }
              }}
            >
              Decline
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function ClubMembers({ clubId }: { clubId: string }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery<{ total: number; items: { id: string; name: string }[] }>({
    queryKey: ["my-club-members", clubId, page, search],
    queryFn: () => api("/membership/me/club-members?" + new URLSearchParams({ clubId, search, page: String(page) })),
    enabled: open,
  });
  return <details className="spaced" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Other members in your club</summary>
    <label className="spaced">Find a member<input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
    <ErrorBox error={query.error} />
    {open && query.isPending && <Skeleton />}
    {query.data && <>
      {query.data.items.length ? <ul>{query.data.items.map(member => <li key={member.id}>{member.name}</li>)}</ul> : <p>No members found.</p>}
      {query.data.total > 50 && <div className="header-actions">
        <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="secondary" disabled={page * 50 >= query.data.total} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </>}
  </details>;
}
