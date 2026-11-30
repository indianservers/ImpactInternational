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

function useAnnouncementInbox() {
  const { w, me } = useWorkspace();
  const key = ["member-announcements", w?.id, me?.id];
  const inbox = useQuery<Announcement[]>({
    queryKey: key,
    queryFn: () => api("/communications/announcements"),
    enabled: !!w?.permissions.some(p => ["directory.view", "communications.view", presidentAnnouncementPermission].includes(p)),
    staleTime: 30_000,
  });
  return { key, inbox };
}

export function AnnouncementBanner() {
  const { inbox } = useAnnouncementInbox();
  const unread = inbox.data?.filter(notice => notice.acknowledgment ? !notice.acknowledged : !notice.seen) ?? [];
  if (!unread.length) return null;
  return <aside className="panel president-notice" aria-label="Unread announcements">
    <header><div><small>{unread[0].organization} · New announcement</small>
      <h3>{unread[0].title}</h3></div><Bell size={20} aria-hidden="true" /></header>
    <p>{unread[0].body}</p>
    <Link className="button secondary" to="/app/announcements">
      Open announcements{unread.length > 1 ? ` (${unread.length} unread)` : ""}
    </Link>
  </aside>;
}

export default function PresidentAnnouncements() {
  const { w } = useWorkspace();
  const client = useQueryClient();
  const canSend = w?.permissions.includes(presidentAnnouncementPermission) || w?.permissions.includes("communications.send");
  const { key, inbox } = useAnnouncementInbox();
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
