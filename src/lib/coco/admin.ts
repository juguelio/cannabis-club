import type { ChatMode, Options } from "./rules";
import type { Expression } from "./language";

export type Feedback = { vote:"good"|"bad"; reason?:string; proposed:boolean; version:number };
export type Proposal = {
  id:string; at:number; question:string; answer:string; source:"team"|"weekly";
  state:"pending"|"approved"|"rejected"; decidedAt?:number;
  title?:string; current?:string; disabled?:boolean; protected?:boolean; link?:string;
};
type Counts = { text:string; count:number }[];
export type Report = {
  start:number; end:number; since:number; auto:number; rated:number; wrong:number; repeated:number;
  drafts:number; accepted:number; edited:number; sensitive:number; routed:number; duration:number; samples:number;
  unlisted:number; positive:number; negative:number;
  questions:Counts; fixes:Counts; lost:Counts; proposed:Pick<Proposal,"question"|"source">[];
  cases:{chatId:string;at:number;topic:string}[];
};
export type Learning = { proposals:Proposal[]; expressions?:Expression[]; current:Report; previous:Report|null; reports:Report[] };
export type Chat = {
  draftId?:string; feedback?:Feedback;
  memory?:{focus:string|null;covered:string[];pending:string[];human:boolean};
  recognized?: boolean;
  mode: ChatMode;
  preferred: Exclude<ChatMode,"off">;
  canSuggest: boolean;
  id: string; name: string; peer: string; test: boolean; revision: number; lastAt: string;
  unread: number; handoff: string | null; owner: string | null; mine: boolean;
  queued: boolean; draft: string | null; canSend: boolean; preview: string; failed: boolean;
};
export type TopicUsage = { count: number; at: number | null };
export type CatalogChange = {id:string; at:number; author:string; label:string};
type Question = TopicUsage & { question: string; answer: string };
export type CatalogData = {
  changes?: CatalogChange[];
  base: (Question & { id: string })[];
  custom: TopicUsage[];
  pending: Question[];
  system: (Question & { id: string })[];
};
export type ChatAttachment = {
  kind: "voice" | "audio" | "image";
  state: "pending" | "ready" | "expired" | "private" | "failed" | "large";
  size?: number;
  parts?: number;
  expires?: number;
  caption?: string;
  speech?: "pending" | "ready" | "unclear" | "failed";
  transcript?: string;
};
export type Inbox = {
  config: {
    revision: number; paused: boolean; options: Options; online: boolean; modelName?: string;
    automatic: number; drafting: number; catalog?: CatalogData; learning?:Learning;
    state: "idle" | "starting" | "qr" | "connected" | "reconnecting" | "error";
    error?: string; qr?: string; phone?: string; demo: boolean; lastEventAt?: string;
  };
  selected?: string; chats: Chat[]; more: boolean; older: boolean;
  messages: { id: string; body: string; author: string | null; source: string; status: string; at: string; attachment?: ChatAttachment; reviewable?:boolean; feedback?:Feedback }[];
};
