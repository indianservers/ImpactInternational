import {useState} from "react";
import {api} from "../api";
import {ErrorBox} from "../App";

type ImportResult = {
  total: number;
  imported: number;
  ready: number;
  rows: {row: number; membershipId: string; status: string}[];
};

export default function WhatsAppConsentImport() {
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<ImportResult>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  function change(value: string) {
    setCsv(value);
    setResult(undefined);
    setConfirmed(false);
    setError(undefined);
  }

  async function run(apply: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      setResult(await api<ImportResult>("/communications/whatsapp/consent-import", "POST", {csv, apply, confirmed}));
      if (apply) setConfirmed(false);
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }

  return <details className="panel">
    <summary>Import WhatsApp consent</summary>
    <div className="form-stack">
      <p>Import permission that members already gave for Impact’s WhatsApp membership updates. Use the saved mobile number, the time they agreed, and a reference to the original consent record.</p>
      <label>Consent CSV file<input type="file" accept=".csv,text/csv" disabled={busy} onChange={async event => {
        const file = event.currentTarget.files?.[0];
        if (!file) return;
        if (file.size > 800_000) {
          change("");
          setError(new Error("Choose a CSV file under 800 KB."));
          return;
        }
        try { change(await file.text()); }
        catch (error) { change(""); setError(error); }
      }}/></label>
      <label>CSV contents<textarea rows={5} value={csv} disabled={busy} onChange={event => change(event.target.value)}
        placeholder={"membership_id,mobile,consented_at,evidence_reference\nICI-0123,+919000000000,2026-11-20T10:30:00+05:30,Membership form record 123"}/></label>
      <div className="gov-actions">
        <button type="button" className="secondary" onClick={() => run(false)} disabled={busy || !csv.trim()}>Preview consent import</button>
      </div>
      <ErrorBox error={error}/>
      {result && <>
        <p role="status">{result.total} rows · {result.ready} ready · {result.imported} imported</p>
        <div className="table-wrap"><table><thead><tr><th>CSV row</th><th>Membership ID</th><th>Result</th></tr></thead>
          <tbody>{result.rows.map(row => <tr key={row.row}><td>{row.row}</td><td>{row.membershipId}</td><td>{row.status}</td></tr>)}</tbody>
        </table></div>
        {result.ready > 0 && <>
          <label className="check-row"><input type="checkbox" checked={confirmed} disabled={busy}
            onChange={event => setConfirmed(event.target.checked)}/>I confirm these members agreed to receive Impact International membership updates on WhatsApp at the listed numbers.</label>
          <div className="gov-actions"><button type="button" disabled={busy || !confirmed} onClick={() => run(true)}>Import {result.ready} consent records</button></div>
        </>}
      </>}
    </div>
  </details>;
}
