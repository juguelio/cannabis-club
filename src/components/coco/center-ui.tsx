"use client";

import type { ReactNode } from "react";
import { ArrowLeft, ChevronRight, X, type LucideIcon } from "lucide-react";
import { Dialog } from "../dialog";

export function Mark() {
  return (
    <svg className="kh-mascot" viewBox="0 0 62 62" fill="none" aria-hidden="true">
      <circle cx="31" cy="31" r="30.5" fill="#207456" />
      <path d="M31 24C32 13 24 9 15 10c0 7 3.5 13 16 14" fill="#d5f79e" />
      <path d="M31 23c-1-9 5-17 16-17 1 11-7 18-16 17" fill="#9de296" />
      <path d="M31 25v-2c-1-4-4-6-8-8m8 8c1-3 4-7 8-10" stroke="#36985e" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="7" y="32" width="48" height="12" rx="5.8" fill="#c7f292" />
      <rect x="11" y="21" width="40" height="32" rx="13" fill="#f2ffeb" />
      <rect x="15" y="26" width="32" height="22" rx="10" fill="#103f32" />
      <g fill="#d5f79e">
        <ellipse cx="24.5" cy="35.3" rx="2.1" ry="3" />
        <ellipse cx="37.5" cy="35.3" rx="2.1" ry="3" />
      </g>
      <path d="M27 40q4 4 8 0" stroke="#d5f79e" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Preview({ question, text, web = false }: { question: string; text: string; web?: boolean }) {
  return (
    <div className={"kh-chat" + (web ? " portal" : "")} aria-live="polite">
      <div className="kh-bubble kh-out">{question || "Tu frase de ejemplo"}</div>
      <div className="kh-reply">
        <Mark />
        <div className="kh-bubble">
          <b>COCO</b>
          {text}
        </div>
      </div>
    </div>
  );
}
export function Option({
  label,
  description,
  icon: Icon,
  click,
  tone = "",
  disabled = false,
}: {
  label: string;
  description: string;
  icon: LucideIcon;
  click: () => void;
  tone?: string;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="kh-card-action" disabled={disabled} onClick={click}>
      <span className={"kh-square " + tone}>
        <Icon />
      </span>
      <span className="kh-item-copy">
        <b>{label}</b>
        <span className="kh-small">{description}</span>
      </span>
      <ChevronRight />
    </button>
  );
}
export function Modal({
  title,
  close,
  children,
  back,
  wide = false,
  legacy = false,
  footer,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  back?: () => void;
  wide?: boolean;
  legacy?: boolean;
  footer?: ReactNode;
  busy?: boolean;
}) {
  return (
    <Dialog
      open
      onClose={() => {
        if (!busy) close();
      }}
      labelledBy="kh-title"
      className={"kh-modal" + (wide || legacy ? " kh-expanded" : "")}
    >
      <div className="kh">
        <div className="kh-dialog-head">
          {back && (
            <button type="button" className="kh-close" aria-label="Volver" onClick={back} disabled={busy}>
              <ArrowLeft />
            </button>
          )}
          <h2 className="kh-headcopy" id="kh-title">
            {title}
          </h2>
          <button type="button" aria-label="Cerrar" className="kh-close" onClick={close} disabled={busy}>
            <X />
          </button>
        </div>
      </div>
      {legacy ? (
        <div className="kh-legacy">{children}</div>
      ) : (
        <div className="kh">
          <div className="kh-dialog-body">{children}</div>
        </div>
      )}
      {footer && (
        <div className="kh">
          <div className="kh-dialog-foot">{footer}</div>
        </div>
      )}
    </Dialog>
  );
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="kh-field">
      {label}
      {children}
    </label>
  );
}
export function Button({
  children,
  click,
  primary = false,
  disabled = false,
}: {
  children: ReactNode;
  click: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button type="button" className={"kh-button" + (primary ? " kh-cta" : "")} disabled={disabled} onClick={click}>
      {children}
    </button>
  );
}
