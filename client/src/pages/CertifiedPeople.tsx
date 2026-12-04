import {useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {Link} from "react-router-dom";
import {api} from "../api";
import {PageHeader, ErrorBox, useWorkspace} from "../App";
import {MemberCertifications} from "./Certifications";
import "./CertifiedPeople.css";

type Program = {id: string; name: string; active: boolean};
type Registration = {program: string; name: string; email: string; phone: string};
type Participant = {
  id: string;
  name: string;
  email: string;
  mobile?: string;
  clubs: string[];
  registrations: Registration[];
  certificates: {id: string; program: string; certificateId: string; verified: boolean}[];
};
const nationalPst = ["National President", "National Secretary", "National Treasurer"];
const displayProgram = (name: string) =>
  name === "Train the Trainer" ? "Train the Trainers" :
  name === "Effetive Public Speaking" ? "Effective Public Speaking" : name;

export function MyCertifications() {
  const qc = useQueryClient();
  const [programId, setProgramId] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const profile = useQuery<{name: string; email: string; phone: string; enrolled: boolean; clubMember: boolean}>({
    queryKey: ["portal-me"], queryFn: () => api("/portal/me"),
  });
  const programs = useQuery<Program[]>({queryKey: ["training-programs"], queryFn: () => api("/certifications")});
  const registrations = useQuery<string[]>({queryKey: ["portal-registrations"], queryFn: () => api("/portal/registrations")});

  async function register(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await api("/portal/registrations", "POST", {programId, name: data.get("name"), phone: data.get("phone")});
      await Promise.all([
        qc.invalidateQueries({queryKey: ["portal-registrations"]}),
        qc.invalidateQueries({queryKey: ["portal-me"]}),
        qc.invalidateQueries({queryKey: ["member-certifications"]}),
      ]);
      setProgramId("");
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }

  return <>
    <PageHeader title="Certifications" description="Register for a program and download your issued certificates. Club membership is optional."/>
    <ErrorBox error={profile.error || programs.error || registrations.error || error}/>
    {profile.data && <form className="panel form-stack" onSubmit={register}>
      <h2>Register for a program</h2>
      <label>Program<select required value={programId} onChange={e => setProgramId(e.target.value)}>
        <option value="">Choose a program</option>
        {programs.data?.filter(p => p.active && !registrations.data?.includes(p.id)).map(p =>
          <option value={p.id} key={p.id}>{displayProgram(p.name)}</option>)}
      </select></label>
      <label>Full name<input name="name" autoComplete="name" defaultValue={profile.data.name} required minLength={2} maxLength={150}/></label>
      <label>Mobile number<input name="phone" type="tel" autoComplete="tel" defaultValue={profile.data.phone} required maxLength={32}/></label>
      <label>Verified email<input type="email" value={profile.data.email} readOnly/></label>
      <button disabled={busy || !programId}>{busy ? "Registering…" : "Register"}</button>
      {!!registrations.data?.length && <div role="status">
        <h3>Registered programs</h3>
        <ul>{programs.data?.filter(p => registrations.data?.includes(p.id)).map(p => <li key={p.id}>{displayProgram(p.name)}</li>)}</ul>
      </div>}
    </form>}
    {profile.data && (profile.data.enrolled || profile.data.clubMember ? <MemberCertifications/> :
      <section className="panel"><h2>Training certifications</h2><p>No training certifications recorded.</p>
        <button disabled={busy} onClick={async () => {
          setBusy(true);
          setError(undefined);
          try {
            await api("/portal/enroll", "POST", {});
            await qc.invalidateQueries({queryKey: ["portal-me"]});
          } catch (error) { setError(error); }
          finally { setBusy(false); }
        }}>Find certificates for my verified email</button>
      </section>)}
  </>;
}

export default function CertifiedPeople() {
  const {me, w} = useWorkspace();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [programId, setProgramId] = useState("");
  const [kind, setKind] = useState("All");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{id: string; name: string}>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const canReview = !!w && (!!me?.platformAdmin || nationalPst.includes(w.role));
  const canIssue = !!me?.platformAdmin || w?.role === "National President";
  const programs = useQuery<Program[]>({
    queryKey: ["training-programs", w?.id], queryFn: () => api("/certifications"), enabled: canReview,
  });
  const filters = new URLSearchParams({search, kind, page: String(page)});
  if (programId) filters.set("programId", programId);
  const participants = useQuery<{items: Participant[]; total: number}>({
    queryKey: ["certified-people", w?.id, search, programId, kind, page],
    queryFn: () => api("/platform/participants?" + filters), enabled: canReview,
  });

  async function addParticipant(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError(undefined);
    try {
      const person = await api<{id: string}>("/platform/participants", "POST", data);
      setSelected({id: person.id, name: String(data.name)});
      setAdding(false);
      await qc.invalidateQueries({queryKey: ["certified-people"]});
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }

  if (!canReview) return <section className="panel">Certification register access is restricted.</section>;
  return <>
    <PageHeader title={canIssue ? "Manage Certifications" : "Certification register"} description="Program registrations and certificates for club members and independent participants."/>
    {canIssue && <p><Link to="/app/certifications">Manage certification programs</Link></p>}
    <div className="section-heading">
      <h2>Participants</h2>
      {canIssue && <button onClick={() => setAdding(!adding)}>{adding ? "Close form" : "Add participant"}</button>}
    </div>
    {adding && <form className="panel form-stack" onSubmit={addParticipant}>
      <label>Full name<input name="name" required minLength={2} maxLength={150}/></label>
      <label>Email<input name="email" type="email" required maxLength={254}/></label>
      <label>Mobile number<input name="phone" type="tel" required maxLength={32}/></label>
      <button disabled={busy}>Save participant</button>
    </form>}
    {selected && <section className="panel spaced">
      <div className="section-heading"><h2>{selected.name}</h2>
        <button className="secondary" onClick={() => {
          setSelected(undefined);
          void qc.invalidateQueries({queryKey: ["certified-people"]});
        }}>Close details</button>
      </div>
      <MemberCertifications key={selected.id} personId={selected.id} editable={canIssue}/>
    </section>}
    <div className="learning-filters">
      <label>Search people<input type="search" value={search} placeholder="Name, email or mobile" onChange={e => {setSearch(e.target.value); setPage(1);}}/></label>
      <label>Program<select value={programId} onChange={e => {setProgramId(e.target.value); setPage(1);}}>
        <option value="">All programs</option>
        {programs.data?.map(p => <option key={p.id} value={p.id}>{displayProgram(p.name)}</option>)}
      </select></label>
      <label>Membership<select value={kind} onChange={e => {setKind(e.target.value); setPage(1);}}>
        <option value="All">All participants</option><option value="Club">Club members</option><option value="Independent">Independent participants</option>
      </select></label>
    </div>
    <ErrorBox error={error || participants.error || programs.error}/>
    {participants.isPending && <p>Loading participants…</p>}
    <div className="learning-grid">{participants.data?.items.map(p => <article className="panel learning-card" key={p.id}>
      <span className="badge">{p.clubs.length ? "Club member" : "Independent participant"}</span>
      <h3>{p.name}</h3><p>{p.email}</p>{p.mobile && <p>{p.mobile}</p>}
      {!!p.clubs.length && <p>{p.clubs.join(" · ")}</p>}
      {p.registrations.map(r => <div className="learning-certificate" key={r.program}>
        <strong>{displayProgram(r.program)}</strong><span>Registered</span><small>{r.name} · {r.email} · {r.phone}</small>
      </div>)}
      {p.certificates.map(c => <div className="learning-certificate" key={c.id}>
        <strong>{displayProgram(c.program)}</strong><small>{c.certificateId}</small>
        <span>{c.verified ? "Verified" : "Awaiting issuance or verification"}</span>
      </div>)}
      <button className="secondary" onClick={() => setSelected(p)}>{canIssue ? "Manage certifications" : "View certifications"}</button>
    </article>)}</div>
    {participants.data?.total === 0 && <p>No participants found.</p>}
    {participants.data && participants.data.total > 30 && <div className="context-row">
      <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>{participants.data.total} people · Page {page}</span>
      <button className="secondary" disabled={page * 30 >= participants.data.total} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </>;
}
