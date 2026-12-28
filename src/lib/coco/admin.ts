import type { ChatMode, Options } from "./rules";

export type Chat = {
  recognized?: boolean;
  mode: ChatMode;
  preferred: Exclude<ChatMode,"off">;
  canSuggest: boolean;
  id: string; name: string; peer: string; test: boolean; revision: number; lastAt: string;
  unread: number; handoff: string | null; owner: string | null; mine: boolean;
  queued: boolean; draft: string | null; canSend: boolean; preview: string; failed: boolean;
};
export type TopicUsage = { count: number; at: number | null };
type Question = TopicUsage & { question: string; answer: string };
export type CatalogData = {
  base: (Question & { id: string })[];
  custom: TopicUsage[];
  pending: Question[];
  system: (Question & { id: string })[];
};
export type Inbox = {
  config: {
    revision: number; paused: boolean; options: Options; online: boolean;
    automatic: number; drafting: number; catalog?: CatalogData;
    state: "idle" | "starting" | "qr" | "connected" | "reconnecting" | "error";
    error?: string; qr?: string; phone?: string; demo: boolean; lastEventAt?: string;
  };
  selected?: string; chats: Chat[]; more: boolean; older: boolean;
  messages: { id: string; body: string; author: string | null; source: string; status: string; at: string }[];
};
