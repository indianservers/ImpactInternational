import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ErrorBox, PageHeader, Skeleton, useWorkspace } from "../App";
import CommunicationMembers from "./CommunicationMembers";
import { presidentAnnouncementPermission } from "../navigation";
import "./PresidentAnnouncements.css";

type Announcement = {
  id: string;
  title: string;
  body: string;
  publisher: string;
  organization: string;
  sendAt: string;
  pinned: boolean;
  seen: boolean;
  acknowledgment: boolean;
  acknowledged: boolean;
};

export default function PresidentAnnouncements() {
  const { w } = useWorkspace();
  const client = useQueryClient();
  const canSend = w?.permissions.includes(presidentAnnouncementPermission) || w?.permissions.includes("communications.send");
  const key = ["member-announcements", w?.id];
  const inbox = useQuery<Announcement[]>({
    queryKey: key,
    queryFn: () => api("/communications/announcements"),
    enabled: !!w,
  });
  const markRead = useMutation({
    mutationFn: (id: string) => api("/communications/announcements/" + id + "/acknowledge", "POST", {}),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  return <div className="president-announcements">
    <PageHeader title="Announcements" description="Read official updates sent to you by Impact leadership.">
      <Link className="button secondary" to="/app/community">Activity feed</Link>
      {canSend && <Link className="button" to="/app/community?compose=activity"><Plus size={16}/>Publish activity</Link>}
    </PageHeader>
    {canSend && <CommunicationMembers/>}
    <section className="announcement-inbox" aria-label="Received announcements">
      <h2>Received announcements</h2>
      <ErrorBox error={inbox.error || markRead.error}/>
      {inbox.isPending ? <Skeleton/> : inbox.data?.length === 0 ? <div className="panel announcement-empty">
        <Bell size={24} aria-hidden="true"/>
        <p>Announcements sent to you will appear here.</p>
      </div> : inbox.data?.map(notice => {
        const read = notice.acknowledgment ? notice.acknowledged : notice.seen;
        return <article className="panel president-notice" key={notice.id}>
          <header><div><h3>{notice.title}</h3><small>{[notice.organization, notice.publisher].filter(Boolean).join(" · ")}</small></div>
            {notice.pinned && <span className="badge">Pinned</span>}</header>
          <p>{notice.body}</p>
          <div className="president-notice-actions">
            <time dateTime={notice.sendAt}>{new Date(notice.sendAt).toLocaleDateString()}</time>
            {read ? <span><Check size={15}/>{notice.acknowledgment ? "Acknowledged" : "Read"}</span>
              : <button type="button" className="secondary" disabled={markRead.isPending}
                onClick={() => markRead.mutate(notice.id)}>{notice.acknowledgment ? "Acknowledge" : "Mark read"}</button>}
          </div>
        </article>;
      })}
    </section>
  </div>;
}
