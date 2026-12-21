import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  Check, ChevronDown, Download, Eraser, FileText, Lock, MessageCircle, MoreHorizontal, PenLine, Send, ShieldCheck,
  Type as TypeIcon, UserPlus, X, XCircle,
} from "lucide-react";
import type { PortalField, SignatureInput } from "@/legal/lib/firm-offers/portal-signing";

// The page a law firm opens from Peter's proposal email to read and sign it,
// and where Peter countersigns. Replaces Annature (Peter, 2026-12-17).
// 2026-12-21 rebuilt to feel like DocuSign, phone first (Peter: "this is
// showing them how professional we are"): the whole proposal as one scroll
// of pages, a guided Start → Next → Finish button, and a proper finish screen.
// Later that day (Peter: "it doesn't actually look like you're signing the
// document"): yellow "Sign here" / field tags sit on the pages themselves and
// fill in as you go, plus DocuSign's Other actions: ask a question, send to
// someone else to sign, decline.
export const Route = createFileRoute("/sign-proposal")({
  head: () => ({
    meta: [
      { title: "Review and sign — BOLD" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
      { name: "theme-color", content: "#0b1033" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Dancing+Script:wght@600&display=swap" },
    ],
  }),
  component: SignProposalPage,
});

type Session = {
  party: "firm" | "peter";
  firmName: string;
  signerName: string;
  signerEmail: string;
  startDate: string | null;
  fields: PortalField[];
  consentText: string;
  state: "ready" | "signed" | "waiting" | "closed" | "declined";
  completed: boolean;
  signedAt: string | null;
  forwardedBy: string | null;
};

type Gone = { kind: "forwarded"; name: string; email: string } | { kind: "declined" };

const BLUE = "#1d33ff";
const NAVY = "#0b1033";

const STYLES = `
.sp{min-height:100vh;min-height:100dvh;background:#eef0f5;color:#111427;font-family:Inter,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.sp *{box-sizing:border-box}
.sp button{font:inherit;cursor:pointer}
.sp-bar{position:sticky;top:0;z-index:30;background:${NAVY};color:#fff;box-shadow:0 1px 0 #ffffff14,0 6px 20px #0b103333}
.sp-bar-in{max-width:1040px;margin:0 auto;display:flex;align-items:center;gap:12px;padding:10px 16px;min-height:60px}
.sp-logo{width:34px;height:34px;border-radius:99px;flex:none;background:#fff}
.sp-doc{min-width:0;flex:1}
.sp-doc b{display:block;font-size:14px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-.1px}
.sp-doc span{display:flex;align-items:center;gap:5px;font-size:11.5px;color:#aab1d6;margin-top:1px}
.sp-cta{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:10px;background:#ffd23f;color:#111427;font-weight:700;font-size:14px;padding:10px 18px;box-shadow:0 2px 0 #c99b00;transition:transform .12s,filter .12s;white-space:nowrap}
.sp-cta:hover{filter:brightness(1.04)}.sp-cta:active{transform:translateY(1px)}
.sp-cta:disabled{opacity:.6;cursor:default}
.sp-cta.blue{background:${BLUE};color:#fff;box-shadow:0 2px 0 #0f1fb8}
.sp-bar .sp-cta{display:none}
@media(min-width:760px){.sp-bar .sp-cta{display:inline-flex}}
.sp-progress{height:3px;background:#ffffff1a}
.sp-progress i{display:block;height:100%;background:#ffd23f;transition:width .35s ease}

.sp-main{max-width:1040px;margin:0 auto;padding:20px 12px 140px}
@media(min-width:760px){.sp-main{padding:28px 20px 80px}}

.sp-card{background:#fff;border-radius:16px;box-shadow:0 1px 2px #10182814,0 8px 24px -12px #10182826;border:1px solid #e3e6ef}
.sp-intro{display:flex;gap:14px;padding:18px;align-items:flex-start}
@media(min-width:760px){.sp-intro{padding:22px 24px}}
.sp-av{width:44px;height:44px;border-radius:99px;flex:none;display:grid;place-items:center;background:${BLUE};color:#fff;font-weight:700;font-size:16px}
.sp-intro h1{font-size:18px;font-weight:700;letter-spacing:-.3px;margin:0;line-height:1.3}
.sp-intro p{font-size:14px;color:#5b6180;margin:5px 0 0;line-height:1.5}
.sp-start{display:inline-flex;gap:6px;margin-top:10px;font-size:12.5px;color:#5b6180;background:#f3f4f8;border-radius:8px;padding:5px 10px}.sp-start b{color:#111427}
.sp-steps{display:flex;gap:6px;padding:0 18px 18px;flex-wrap:wrap}
@media(min-width:760px){.sp-steps{padding:0 24px 22px}}
.sp-step{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:#7a809e;background:#f3f4f8;border-radius:99px;padding:6px 11px 6px 6px}
.sp-step i{width:20px;height:20px;border-radius:99px;display:grid;place-items:center;background:#fff;border:1px solid #d9dce8;font-style:normal;font-size:11px;font-weight:700}
.sp-step.on{color:#111427;background:#e9ecff}.sp-step.on i{background:${BLUE};border-color:${BLUE};color:#fff}
.sp-step.done{color:#0f7a43;background:#e7f7ee}.sp-step.done i{background:#12a150;border-color:#12a150;color:#fff}

.sp-docwrap{margin-top:16px}
.sp-doc-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 4px 10px}
.sp-doc-head h2{font-size:13px;font-weight:650;color:#5b6180;margin:0;display:flex;align-items:center;gap:7px;text-transform:uppercase;letter-spacing:.05em}
.sp-link{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:${BLUE};background:none;border:0;padding:6px 4px;text-decoration:none}
.sp-pages{display:flex;flex-direction:column;gap:14px;align-items:center}
.sp-page{position:relative;width:100%;max-width:860px;background:#fff;border-radius:4px;box-shadow:0 1px 3px #10182824,0 10px 30px -14px #10182840;overflow:hidden}
.sp-page canvas{display:block;width:100%;height:auto}
.sp-page .ph{position:absolute;inset:0;display:grid;place-items:center;color:#a0a5bd;font-size:13px;background:linear-gradient(90deg,#f6f7fa 0%,#fbfbfd 50%,#f6f7fa 100%);background-size:200% 100%;animation:sp-sk 1.4s ease-in-out infinite}
.sp-pno{position:absolute;right:10px;bottom:8px;font-size:11px;font-weight:600;color:#8a90ad;background:#ffffffe6;border-radius:6px;padding:2px 7px}
.sp-pill{position:fixed;left:50%;transform:translateX(-50%);top:76px;z-index:20;background:#111427e6;color:#fff;font-size:12px;font-weight:600;border-radius:99px;padding:6px 12px;pointer-events:none;transition:opacity .25s;backdrop-filter:blur(6px)}
@keyframes sp-sk{0%{background-position:100% 0}100%{background-position:-100% 0}}

.sp-sign{margin-top:22px;scroll-margin-top:84px}
.sp-sign-head{padding:20px 18px 6px;display:flex;gap:12px;align-items:flex-start}
@media(min-width:760px){.sp-sign-head{padding:24px 26px 6px}}
.sp-sign-head .ic{width:38px;height:38px;border-radius:11px;background:#e9ecff;color:${BLUE};display:grid;place-items:center;flex:none}
.sp-sign-head h2{margin:0;font-size:18px;font-weight:700;letter-spacing:-.3px}
.sp-sign-head p{margin:3px 0 0;font-size:13.5px;color:#5b6180;line-height:1.45}
.sp-body{padding:14px 18px 20px}
@media(min-width:760px){.sp-body{padding:16px 26px 26px}}
.sp-sec{font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#7a809e;margin:8px 0 10px}
.sp-grid{display:grid;gap:12px}
@media(min-width:640px){.sp-grid{grid-template-columns:1fr 1fr}.sp-grid .wide{grid-column:1/-1}}
.sp-field{position:relative;display:block}
.sp-field input{width:100%;font:inherit;font-size:16px;color:#111427;background:#fbfbfd;border:1.5px solid #dadded;border-radius:12px;padding:22px 14px 8px;outline:none;transition:border-color .15s,box-shadow .15s,background .15s;-webkit-appearance:none}
.sp-field span{position:absolute;left:15px;top:15px;font-size:15px;color:#7a809e;pointer-events:none;transition:all .15s}
.sp-field input:focus,.sp-field input:not(:placeholder-shown){background:#fff}
.sp-field input:focus{border-color:${BLUE};box-shadow:0 0 0 4px #1d33ff1f}
.sp-field input:focus+span,.sp-field input:not(:placeholder-shown)+span{top:7px;font-size:11.5px;font-weight:600;color:#5b6180}
.sp-field.missing input{border-color:#f2b8b5;background:#fffafa}
.sp-field .tick{position:absolute;right:12px;top:50%;transform:translateY(-50%);color:#12a150}
.sp-field em{font-style:normal;font-weight:500;color:#a0a5bd}
.sp-flash{animation:sp-flash 1.1s ease}
@keyframes sp-flash{0%,100%{box-shadow:0 0 0 0 #ffd23f00}30%{box-shadow:0 0 0 6px #ffd23f99}}

.sp-tabs{display:inline-flex;background:#f1f2f7;border-radius:11px;padding:3px;gap:3px;margin-bottom:10px}
.sp-tabs button{display:inline-flex;align-items:center;gap:6px;border:0;background:none;border-radius:8px;padding:7px 13px;font-size:13.5px;font-weight:600;color:#5b6180}
.sp-tabs button.on{background:#fff;color:#111427;box-shadow:0 1px 2px #10182824}
.sp-pad{position:relative;border:1.5px dashed #c5c9dc;border-radius:14px;background:#fff;overflow:hidden}
.sp-pad.inked{border-style:solid;border-color:#b9bfe0}
.sp-pad canvas{display:block;width:100%;height:170px;touch-action:none}
.sp-pad .line{position:absolute;left:22px;right:22px;bottom:38px;border-top:1.5px solid #d6d9e6;pointer-events:none}
.sp-pad .x{position:absolute;left:22px;bottom:42px;font-size:20px;color:#b0b5cc;pointer-events:none;font-weight:300}
.sp-pad .hint{position:absolute;inset:0;display:grid;place-items:center;font-size:14px;color:#a0a5bd;pointer-events:none}
.sp-pad .meta{position:absolute;left:22px;bottom:12px;font-size:11px;color:#a0a5bd;pointer-events:none}
.sp-clear{position:absolute;right:10px;top:10px;display:inline-flex;align-items:center;gap:5px;border:1px solid #e3e6ef;background:#fff;border-radius:8px;padding:5px 9px;font-size:12px;font-weight:600;color:#5b6180}
.sp-typed{font-family:"Dancing Script",cursive;font-size:44px;line-height:1;color:#141a40;padding:44px 22px 52px;min-height:170px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.sp-consent{display:flex;gap:12px;align-items:flex-start;margin-top:18px;padding:14px;border-radius:12px;background:#f6f7fb;border:1.5px solid transparent;cursor:pointer;font-size:13.5px;line-height:1.5;color:#3b4060}
.sp-consent.missing{border-color:#f2b8b5;background:#fffafa}
.sp-box{width:22px;height:22px;border-radius:7px;border:1.5px solid #b9bfd6;background:#fff;flex:none;display:grid;place-items:center;margin-top:1px;transition:all .15s}
.sp-box.on{background:${BLUE};border-color:${BLUE};color:#fff}
.sp-consent input{position:absolute;opacity:0;pointer-events:none}
.sp-err{margin-top:14px;padding:11px 14px;border-radius:10px;background:#fef3f2;color:#b42318;font-size:13.5px;font-weight:550}
.sp-finish{margin-top:18px;width:100%;padding:16px 18px;font-size:16px;border-radius:12px}
.sp-legal{display:flex;gap:8px;align-items:flex-start;margin-top:14px;font-size:12px;color:#7a809e;line-height:1.5}

.sp-dock{position:fixed;left:0;right:0;bottom:0;z-index:40;background:#ffffffeb;backdrop-filter:blur(12px);border-top:1px solid #e3e6ef;padding:10px 14px calc(10px + env(safe-area-inset-bottom));display:flex;align-items:center;gap:12px}
.sp-dock .txt{flex:1;min-width:0;font-size:12.5px;color:#5b6180;line-height:1.3}
.sp-dock .txt b{display:block;color:#111427;font-size:14px}
.sp-dock .sp-cta{padding:13px 20px;font-size:15px}
@media(min-width:760px){.sp-dock{display:none}}

.sp-done{padding:30px 20px 26px;text-align:center}
@media(min-width:760px){.sp-done{padding:40px 30px 34px}}
.sp-seal{width:76px;height:76px;border-radius:99px;margin:0 auto;display:grid;place-items:center;background:#12a150;color:#fff;box-shadow:0 0 0 10px #12a1501f,0 12px 30px -8px #12a15080;animation:sp-pop .5s cubic-bezier(.2,1.4,.4,1) both}
@keyframes sp-pop{0%{transform:scale(.4);opacity:0}100%{transform:scale(1);opacity:1}}
.sp-done h1{font-size:24px;font-weight:750;letter-spacing:-.5px;margin:20px 0 6px}
.sp-done p{font-size:14.5px;color:#5b6180;margin:0 auto;max-width:440px;line-height:1.55}
.sp-time{max-width:380px;margin:24px auto 0;text-align:left;display:flex;flex-direction:column}
.sp-t{display:flex;gap:12px;position:relative;padding-bottom:16px}
.sp-t:last-child{padding-bottom:0}
.sp-t:not(:last-child)::after{content:"";position:absolute;left:11px;top:24px;bottom:0;width:2px;background:#e3e6ef}
.sp-t.ok:not(:last-child)::after{background:#12a150}
.sp-t i{width:24px;height:24px;border-radius:99px;flex:none;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:700;background:#fff;border:2px solid #d6d9e6;color:#7a809e}
.sp-t.ok i{background:#12a150;border-color:#12a150;color:#fff}
.sp-t.now i{border-color:${BLUE};color:${BLUE}}
.sp-t b{display:block;font-size:14px;font-weight:650}
.sp-t span{font-size:12.5px;color:#7a809e}
.sp-dl{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:24px}
.sp-ghost{display:inline-flex;align-items:center;gap:7px;border:1.5px solid #dadded;background:#fff;border-radius:10px;padding:10px 16px;font-size:14px;font-weight:600;color:#111427}

.sp-foot{display:flex;flex-wrap:wrap;justify-content:center;gap:6px 16px;margin-top:28px;font-size:12px;color:#8a90ad}
.sp-foot span{display:inline-flex;align-items:center;gap:5px}
.sp-msg{padding:28px 22px;text-align:center}
.sp-msg h1{font-size:20px;font-weight:700;margin:14px 0 6px;letter-spacing:-.3px}
.sp-msg p{font-size:14px;color:#5b6180;margin:0;line-height:1.55}
.sp-spin{width:34px;height:34px;border-radius:99px;border:3px solid #dfe2f0;border-top-color:${BLUE};animation:sp-rot .8s linear infinite;margin:0 auto}
@keyframes sp-rot{to{transform:rotate(360deg)}}

.sp-bar #sp-top-cta{display:flex;align-items:center;gap:8px}
.sp-more{position:relative}
.sp-more-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid #ffffff33;background:#ffffff14;color:#fff;border-radius:10px;padding:9px 11px;font-size:13px;font-weight:600}
.sp-more-btn:hover{background:#ffffff24}
.sp-more-btn span{display:none}
@media(min-width:760px){.sp-more-btn span{display:inline}}
.sp-menu{position:absolute;right:0;top:calc(100% + 8px);width:280px;background:#fff;color:#111427;border-radius:14px;box-shadow:0 18px 50px -10px #0b103366,0 0 0 1px #e3e6ef;padding:6px;z-index:50;animation:sp-in .15s ease}
.sp-menu button,.sp-menu a{display:flex;gap:11px;align-items:flex-start;width:100%;text-align:left;border:0;background:none;border-radius:10px;padding:10px 11px;color:#111427;text-decoration:none;font-size:12.5px}
.sp-menu button:hover,.sp-menu a:hover{background:#f3f4f8}
.sp-menu svg{flex:none;margin-top:1px;color:#5b6180}
.sp-menu span{display:flex;flex-direction:column;color:#7a809e;line-height:1.35}
.sp-menu b{color:#111427;font-size:14px;font-weight:600}
.sp-menu .danger b,.sp-menu .danger svg{color:#c2261b}
.sp-menu hr{border:0;border-top:1px solid #eceef4;margin:4px 6px}
@keyframes sp-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}

.sp-tag{position:absolute;display:flex;align-items:center;justify-content:flex-start;gap:3px;padding:0 4px;border:1.5px dashed #d99a00;background:#fff3bfe8;border-radius:4px;color:#6b4d00;font-weight:700;font-size:11px;line-height:1;white-space:nowrap;cursor:pointer;transition:background .15s,border-color .15s,box-shadow .2s;z-index:2}
.sp-tag:hover{background:#ffe98a}
.sp-tag .req{color:#c2261b;margin-right:1px}
.sp-tag.sig{border-style:solid;background:#ffd23f;color:#111427;box-shadow:0 2px 6px -2px #b38600aa}
.sp-tag.filled{border:1px solid transparent;background:#1d33ff0a;color:#141a40;font-weight:500;box-shadow:none;padding:0 2px}
.sp-tag.filled:hover{border-color:#1d33ff55;background:#1d33ff12}
.sp-tag.sig.filled{align-items:flex-end;padding:0}
.sp-tag img{max-height:100%;max-width:100%;object-fit:contain;object-position:left bottom}
.sp-tag .script{font-family:"Dancing Script",cursive;font-weight:600;color:#141a40;line-height:1;padding-bottom:2px}
.sp-tag .val{overflow:hidden;text-overflow:ellipsis;font-family:Helvetica,Arial,sans-serif;color:#141a40}
.sp-tag.auto{cursor:default;border:1px solid #c9cee6;background:#eef0f8e6;color:#3b4060;font-weight:500;padding:0 3px}
.sp-tag.cur{box-shadow:0 0 0 3px #ffd23f,0 0 0 6px #ffd23f55;animation:sp-pulse 1.6s ease-in-out infinite}
@keyframes sp-pulse{0%,100%{box-shadow:0 0 0 3px #ffd23f,0 0 0 6px #ffd23f55}50%{box-shadow:0 0 0 3px #ffd23f,0 0 0 11px #ffd23f00}}
.sp-flagtip{position:absolute;right:calc(100% + 5px);top:50%;transform:translateY(-50%);background:#111427;color:#ffd23f;font-size:9.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;padding:4px 11px 4px 7px;clip-path:polygon(0 0,80% 0,100% 50%,80% 100%,0 100%);pointer-events:none;white-space:nowrap}

.sp-list{display:flex;flex-direction:column;gap:8px}
.sp-li{display:flex;align-items:center;gap:12px;width:100%;text-align:left;border:1.5px solid #e3e6ef;background:#fbfbfd;border-radius:12px;padding:11px 13px;color:#111427}
button.sp-li:hover{border-color:#c5cbe8;background:#fff}
.sp-li i{width:26px;height:26px;border-radius:99px;flex:none;display:grid;place-items:center;background:#fff3bf;color:#8a6500;font-style:normal}
.sp-li.ok i{background:#12a150;color:#fff}
.sp-li span{flex:1;min-width:0;display:flex;flex-direction:column;font-size:12.5px;color:#7a809e;overflow:hidden}
.sp-li span b{font-size:14px;color:#111427;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-li em{font-style:normal;font-size:13px;font-weight:600;color:${BLUE}}
.sp-li.static{cursor:default}

.sp-sheet-bg{position:fixed;inset:0;z-index:80;background:#0b103373;display:flex;align-items:flex-end;justify-content:center;animation:sp-fade .18s ease;font-family:Inter,system-ui,-apple-system,sans-serif}
@keyframes sp-fade{from{opacity:0}to{opacity:1}}
.sp-sheet{width:100%;max-width:540px;max-height:92dvh;overflow:auto;background:#fff;border-radius:22px 22px 0 0;padding:10px 18px calc(18px + env(safe-area-inset-bottom));box-shadow:0 -20px 60px -20px #0b103366;animation:sp-up .26s cubic-bezier(.2,.9,.3,1)}
@keyframes sp-up{from{transform:translateY(40px);opacity:.4}to{transform:none;opacity:1}}
@media(min-width:760px){.sp-sheet-bg{align-items:center}.sp-sheet{border-radius:18px;padding:22px 26px 24px}.sp-grab{display:none}}
.sp-grab{width:40px;height:5px;border-radius:9px;background:#dfe2ec;margin:0 auto 12px}
.sp-sheet-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:16px}
.sp-sheet-head h3{margin:0;font-size:19px;font-weight:700;letter-spacing:-.3px}
.sp-sheet-head p{margin:4px 0 0;font-size:13.5px;color:#5b6180;line-height:1.45}
.sp-x{border:0;background:#f1f2f7;border-radius:99px;width:34px;height:34px;display:grid;place-items:center;color:#3b4060;flex:none}
.sp-sheet-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:18px}
.sp-sheet-actions .sp-cta{padding:13px 20px;font-size:15px}
@media(max-width:759px){.sp-sheet-actions>*{flex:1;justify-content:center}}
.sp-hint-err{margin-top:8px;font-size:13px;color:#b42318;font-weight:550}
.sp-consent-note{font-size:12.5px;color:#5b6180;line-height:1.5;margin:14px 0 0}
.sp-field.area textarea{width:100%;font:inherit;font-size:16px;color:#111427;background:#fbfbfd;border:1.5px solid #dadded;border-radius:12px;padding:24px 14px 10px;outline:none;resize:vertical;min-height:96px;-webkit-appearance:none}
.sp-field.area textarea:focus{border-color:${BLUE};box-shadow:0 0 0 4px #1d33ff1f;background:#fff}
.sp-field.area textarea:focus+span,.sp-field.area textarea:not(:placeholder-shown)+span{top:7px;font-size:11.5px;font-weight:600;color:#5b6180}
.sp-cta.red{background:#c2261b;color:#fff;box-shadow:0 2px 0 #8f1a12}
.sp-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:96px;z-index:90;display:flex;align-items:center;gap:8px;background:#111427;color:#fff;font-size:14px;font-weight:600;padding:11px 16px;border-radius:12px;box-shadow:0 14px 40px -10px #0b103399;animation:sp-up .25s ease}
@media(min-width:760px){.sp-toast{bottom:32px}}
`;

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/public/proposal-sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({ error: "Something went wrong. Please try again." }));
  if (!r.ok || j.error) throw new Error(j.error ?? "Something went wrong. Please try again.");
  return j as T;
}

function pdfUrl(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
}

function download(base64: string, name: string) {
  const a = document.createElement("a");
  a.href = pdfUrl(base64);
  a.download = name;
  a.click();
}

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-AU", { timeZone: "Australia/Sydney", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

function SignProposalPage() {
  const [ref, setRef] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [pdf, setPdf] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [gone, setGone] = useState<Gone | null>(null);

  const load = useCallback(async (r: string) => {
    setLoading(true);
    setError("");
    try {
      const s = await call<Session>({ ref: r, action: "open" });
      setSession(s);
      const d = await call<{ pdf: string }>({ ref: r, action: "pdf" });
      setPdf((old) => {
        if (old) URL.revokeObjectURL(old);
        return pdfUrl(d.pdf);
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const r = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    setRef(r);
    if (r) void load(r);
    else {
      setError("This signing link is incomplete. Open it again from the email.");
      setLoading(false);
    }
  }, [load]);

  const title = session ? `${session.firmName} — Family Law Marketing Proposal` : "Family Law Marketing Proposal";
  const signing = session?.state === "ready" && !error && !gone;

  return (
    <div className="sp">
      <style>{STYLES}</style>
      <header className="sp-bar">
        <div className="sp-bar-in">
          <img src="/media/bold-logo.png" alt="BOLD" className="sp-logo" />
          <div className="sp-doc">
            <b>{title}</b>
            <span><Lock size={11} /> Secure signing by BOLD</span>
          </div>
          {signing && <div id="sp-top-cta" />}
        </div>
        {signing && <div className="sp-progress"><i style={{ width: `${progress}%` }} /></div>}
      </header>
      <main className="sp-main">
        {loading && !session && (
          <div className="sp-card sp-msg"><div className="sp-spin" /><h1>Opening your proposal</h1><p>This takes a few seconds.</p></div>
        )}
        {error && (
          <div className="sp-card sp-msg">
            <FileText size={34} color="#b42318" />
            <h1>We couldn't open this proposal</h1>
            <p>{error} If you need help, reply to Peter's email.</p>
          </div>
        )}
        {gone?.kind === "forwarded" && (
          <Message title={`Sent to ${gone.name}`} icon="ok">
            They'll get an email at <b>{gone.email}</b> with their own link to sign. This link no longer works. Peter has been told.
          </Message>
        )}
        {gone?.kind === "declined" && (
          <Message title="You've declined to sign">Peter has been told, along with your reason. He'll be in touch.</Message>
        )}
        {session && !error && !gone && <Body session={session} pdf={pdf} refValue={ref} onSigned={() => load(ref)} onProgress={setProgress} onGone={(g) => { setGone(g); window.scrollTo({ top: 0 }); }} />}
        <footer className="sp-foot">
          <span><ShieldCheck size={13} /> Encrypted connection</span>
          <span><Lock size={12} /> Every view and signature is recorded</span>
          <span>© BOLD Marketing</span>
        </footer>
      </main>
    </div>
  );
}

function Body({ session, pdf, refValue, onSigned, onProgress, onGone }: { session: Session; pdf: string; refValue: string; onSigned: () => void; onProgress: (n: number) => void; onGone: (g: Gone) => void }) {
  const first = session.signerName.split(" ")[0] || "there";
  if (session.state === "declined")
    return <Message title="This proposal was declined">Peter has been told. If that was a mistake, reply to his email and he'll send it again.</Message>;
  if (session.state === "closed")
    return <Message title="This proposal is no longer open for signing">Peter may have sent you a newer version. Check your email, or reply to Peter.</Message>;
  if (session.state === "waiting")
    return <Message title="Not ready to countersign yet">The firm hasn't signed yet. You'll get an email as soon as they do.</Message>;
  if (session.state === "signed")
    return (
      <>
        <Done session={session} refValue={refValue} pdf={pdf} first={first} />
        {pdf && <DocView url={pdf} title="Your proposal" />}
      </>
    );
  return <Signing session={session} pdf={pdf} refValue={refValue} onSigned={onSigned} onProgress={onProgress} onGone={onGone} first={first} />;
}

function Message({ title, children, icon }: { title: string; children: ReactNode; icon?: "ok" }) {
  return (
    <div className="sp-card sp-msg">
      {icon === "ok" ? <div className="sp-seal" style={{ width: 60, height: 60 }}><Send size={26} /></div> : <FileText size={34} color="#7a809e" />}
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}

// ---------- finished ----------

function Done({ session, refValue, pdf, first }: { session: Session; refValue: string; pdf: string; first: string }) {
  const [busy, setBusy] = useState("");
  const get = async (kind: "signed" | "certificate") => {
    setBusy(kind);
    try {
      const d = await call<{ pdf: string }>({ ref: refValue, action: kind });
      download(d.pdf, `${session.firmName} - ${kind === "signed" ? "signed agreement" : "signing certificate"}.pdf`);
    } finally {
      setBusy("");
    }
  };
  const firm = session.party === "firm";
  return (
    <section className="sp-card sp-done">
      <div className="sp-seal"><Check size={38} strokeWidth={3} /></div>
      <h1>{session.completed ? "All signed. You're done." : `Thanks, ${first}. You've signed.`}</h1>
      <p>
        {session.completed
          ? "Both signatures are in. A signed copy and its signing certificate have been emailed to you."
          : "Peter will countersign, then you'll both get the fully signed copy by email. There's nothing else you need to do."}
      </p>
      <div className="sp-time">
        <div className="sp-t ok"><i><Check size={13} strokeWidth={3} /></i><div><b>Proposal sent</b><span>From Peter at BOLD</span></div></div>
        <div className="sp-t ok"><i><Check size={13} strokeWidth={3} /></i><div><b>{firm ? "You signed" : `${session.firmName} signed`}</b><span>{firm && session.signedAt ? fmtDate(session.signedAt) : "Done"}</span></div></div>
        <div className={`sp-t ${session.completed ? "ok" : "now"}`}><i>{session.completed ? <Check size={13} strokeWidth={3} /> : "3"}</i><div><b>Peter countersigns</b><span>{session.completed ? "Done" : "Usually the same day"}</span></div></div>
        <div className={`sp-t ${session.completed ? "ok" : ""}`}><i>{session.completed ? <Check size={13} strokeWidth={3} /> : "4"}</i><div><b>Signed copy emailed to you</b><span>{session.completed ? "Sent" : "Straight after"}</span></div></div>
      </div>
      <div className="sp-dl">
        {session.completed ? (
          <>
            <button className="sp-cta blue" disabled={!!busy} onClick={() => get("signed")}><Download size={16} />{busy === "signed" ? "Preparing…" : "Download signed agreement"}</button>
            <button className="sp-ghost" disabled={!!busy} onClick={() => get("certificate")}><ShieldCheck size={16} />{busy === "certificate" ? "Preparing…" : "Signing certificate"}</button>
          </>
        ) : (
          pdf && <a className="sp-ghost" href={pdf} download={`${session.firmName} - proposal.pdf`}><Download size={16} /> Download a copy</a>
        )}
      </div>
    </section>
  );
}

// ---------- the document ----------

type PdfDoc = PDFDocumentProxy;
type PageSize = { w: number; h: number };
/** Things drawn on top of a page (the signing tags), given how much the page is scaled. */
type Overlay = (n: number, scale: number, size: PageSize) => ReactNode;

function usePdf(url: string) {
  const [doc, setDoc] = useState<PdfDoc>();
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    void import("pdfjs-dist")
      .then(async (pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        const task = pdfjs.getDocument({ url, isEvalSupported: false });
        destroy = () => task.destroy();
        const d = await task.promise;
        // Show the pages straight away sized like page 1, then correct any
        // page that's a different size.
        const v1 = (await d.getPage(1)).getViewport({ scale: 1 });
        const all = Array.from({ length: d.numPages }, () => ({ w: v1.width, h: v1.height }));
        if (cancelled) return;
        setSizes(all); setDoc(d);
        for (let i = 2; i <= d.numPages; i++) {
          const v = (await d.getPage(i)).getViewport({ scale: 1 });
          if (cancelled) return;
          if (Math.abs(v.width - all[i - 1]!.w) > 1 || Math.abs(v.height - all[i - 1]!.h) > 1)
            setSizes((s) => s.map((x, j) => (j === i - 1 ? { w: v.width, h: v.height } : x)));
        }
      })
      .catch(() => { if (!cancelled) setError("The proposal couldn't be shown on this device. Use Download to open it."); });
    return () => { cancelled = true; void destroy?.(); };
  }, [url]);
  return { doc, sizes, error };
}

function DocView({ url, title, onPageSeen, overlay, onReady }: { url: string; title: string; onPageSeen?: (page: number, total: number) => void; overlay?: Overlay; onReady?: (ok: boolean) => void }) {
  const { doc, sizes, error } = usePdf(url);
  const [current, setCurrent] = useState(1);
  const [pillOn, setPillOn] = useState(false);
  const hide = useRef<number | undefined>(undefined);
  useEffect(() => { if (doc) onReady?.(true); else if (error) onReady?.(false); }, [doc, error, onReady]);
  const seen = (n: number) => {
    setCurrent(n);
    if (window.scrollY < 40) return onPageSeen?.(n, sizes.length);
    setPillOn(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setPillOn(false), 1200);
    onPageSeen?.(n, sizes.length);
  };
  return (
    <section className="sp-docwrap" aria-label="Proposal document">
      <div className="sp-doc-head">
        <h2><FileText size={14} /> {title}{sizes.length ? ` · ${sizes.length} pages` : ""}</h2>
        <a className="sp-link" href={url} download="BOLD proposal.pdf"><Download size={15} /> Download</a>
      </div>
      {error && <div className="sp-card sp-msg"><p>{error}</p></div>}
      <div className="sp-pages">
        {!doc && !error && [0, 1].map((i) => <div key={i} className="sp-page" style={{ aspectRatio: "1 / 1.414" }}><div className="ph">Loading page…</div></div>)}
        {doc && sizes.map((sz, i) => <PdfPage key={i} doc={doc} n={i + 1} size={sz} total={sizes.length} onSeen={seen} overlay={overlay} />)}
      </div>
      {doc && <div className="sp-pill" style={{ opacity: pillOn ? 1 : 0 }}>Page {current} of {sizes.length}</div>}
    </section>
  );
}

function PdfPage({ doc, n, size, total, onSeen, overlay }: { doc: PdfDoc; n: number; size: PageSize; total: number; onSeen: (n: number) => void; overlay?: Overlay }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(n <= 2);
  const [width, setWidth] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const seenRef = useRef(onSeen);
  seenRef.current = onSeen;

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver((e) => setWidth(Math.floor(e[0]!.contentRect.width)));
    ro.observe(el);
    const load = new IntersectionObserver((e) => { if (e[0]!.isIntersecting) setNear(true); }, { rootMargin: "800px 0px" });
    load.observe(el);
    const view = new IntersectionObserver((e) => { if (e[0]!.isIntersecting) seenRef.current(n); }, { threshold: 0.45 });
    view.observe(el);
    return () => { ro.disconnect(); load.disconnect(); view.disconnect(); };
  }, [n]);

  // pdf.js refuses two draws on one canvas at once, so each draw waits for the
  // previous (cancelled) one to finish before starting.
  const running = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!near || !width) return;
    let cancelled = false;
    let cancel: (() => void) | undefined;
    const run = running.current.catch(() => {}).then(async () => {
      if (cancelled || !canvas.current) return;
      const p = await doc.getPage(n);
      if (cancelled || !canvas.current) return;
      const viewport = p.getViewport({ scale: width / p.getViewport({ scale: 1 }).width });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const c = canvas.current;
      c.width = Math.floor(viewport.width * dpr);
      c.height = Math.floor(viewport.height * dpr);
      const task = p.render({ canvasContext: c.getContext("2d")!, viewport, transform: [dpr, 0, 0, dpr, 0, 0] });
      cancel = () => task.cancel();
      await task.promise;
      if (!cancelled) setDrawn(true);
    });
    running.current = run.catch(() => {});
    return () => { cancelled = true; cancel?.(); };
  }, [doc, n, near, width]);

  return (
    <div ref={box} className="sp-page" style={{ aspectRatio: `${size.w} / ${size.h}` }}>
      <canvas ref={canvas} role="img" aria-label={`Proposal page ${n} of ${total}`} />
      {!drawn && <div className="ph">Page {n}</div>}
      {overlay && width > 0 && overlay(n, width / size.w, size)}
      <span className="sp-pno">{n} / {total}</span>
    </div>
  );
}

// ---------- signing ----------

type Adopted = { kind: "type"; text: string } | { kind: "draw"; png: string };
type Sheet =
  | { kind: "field"; key: string }
  | { kind: "signature" }
  | { kind: "question" }
  | { kind: "forward" }
  | { kind: "decline" };

const todayLabel = () => new Date().toLocaleDateString("en-AU", { timeZone: "Australia/Sydney", day: "2-digit", month: "2-digit", year: "numeric" });

function fieldHelp(f: PortalField) {
  if (/ABN|ACN/.test(f.label)) return "Your 11-digit ABN or 9-digit ACN.";
  if (/legal name/i.test(f.label)) return "The registered name of the business entering this agreement.";
  if (/address/i.test(f.label)) return "The firm's registered business address.";
  if (/position/i.test(f.label)) return "Your role at the firm, e.g. Principal or Director.";
  if (/full name/i.test(f.label)) return "Your full name, as it should appear on the agreement.";
  return "";
}

function fieldError(f: PortalField, v: string) {
  const t = v.trim();
  if (!t && f.required) return `Fill in ${f.label.toLowerCase()}.`;
  if (f.key === "firm_registration" && t && !/^(\d{9}|\d{11})$/.test(t.replace(/\s/g, ""))) return "Enter a 9-digit ACN or an 11-digit ABN.";
  return "";
}

function Signing({ session, pdf, refValue, onSigned, onProgress, onGone, first }: {
  session: Session; pdf: string; refValue: string; onSigned: () => void; onProgress: (n: number) => void; onGone: (g: Gone) => void; first: string;
}) {
  const firm = session.party === "firm";
  // Reading order: page by page, top to bottom, left to right.
  const fields = useMemo(
    () => [...session.fields].sort((a, b) => a.page - b.page || b.box.top - a.box.top || a.box.x - b.box.x),
    [session.fields],
  );
  const inputs = fields.filter((f) => f.type === "input");
  const sigFields = fields.filter((f) => f.type === "signature");
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(inputs.map((f) => [f.key, /full_name$/.test(f.key) ? session.signerName : ""])),
  );
  const [adopted, setAdopted] = useState<Adopted | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [readPages, setReadPages] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [pagesOk, setPagesOk] = useState<boolean | null>(null);
  const [toast, setToast] = useState("");
  const finishRef = useRef<HTMLElement>(null);

  // What's still to do, in reading order. One signature covers every "Sign here".
  const todo = fields.filter((f) =>
    f.type === "input" ? f.required && !!fieldError(f, values[f.key] ?? "") : f.type === "signature" ? !adopted && f === sigFields[0] : false,
  );
  const total = inputs.filter((f) => f.required).length + (sigFields.length ? 1 : 0);
  const done = total - todo.length;
  const ready = todo.length === 0;
  const nextField = todo[0];
  const reviewed = started || (pageCount > 0 && readPages >= pageCount);

  useEffect(() => { onProgress(started ? Math.round((done / Math.max(total, 1)) * 100) : 0); }, [done, total, started, onProgress]);
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(""), 3800); return () => window.clearTimeout(t); }, [toast]);

  const open = (f: PortalField) => setSheet(f.type === "signature" ? { kind: "signature" } : { kind: "field", key: f.key });

  /** Takes you to a tag on the page, puts it in the top part of the screen and flashes it. */
  const goTo = (f: PortalField, thenOpen: boolean) => {
    const el = document.querySelector<HTMLElement>(`[data-tag="${CSS.escape(f.key)}"]`);
    if (!el || pagesOk === false) return thenOpen ? open(f) : undefined;
    const y = el.getBoundingClientRect().top + window.scrollY - Math.min(220, window.innerHeight * 0.3);
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    el.classList.remove("sp-flash");
    void el.offsetWidth;
    el.classList.add("sp-flash");
    if (thenOpen) window.setTimeout(() => open(f), 520);
  };

  /** DocuSign-style guide: jump to the next spot still to fill. */
  const next = (after?: { values?: Record<string, string>; adopted?: Adopted | null }) => {
    setStarted(true);
    const v = after?.values ?? values;
    const a = after && "adopted" in after ? after.adopted : adopted;
    const left = fields.filter((f) =>
      f.type === "input" ? f.required && !!fieldError(f, v[f.key] ?? "") : f.type === "signature" ? !a && f === sigFields[0] : false,
    );
    if (left[0]) return goTo(left[0], true);
    finishRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const submit = async () => {
    setError("");
    setStarted(true);
    if (!ready) return next();
    setBusy(true);
    const signature: SignatureInput | null = !sigFields.length || !adopted
      ? null
      : adopted.kind === "type" ? { kind: "typed", text: adopted.text } : { kind: "drawn", png: adopted.png };
    try {
      await call({ ref: refValue, action: "sign", values, signature, consent: true });
      window.scrollTo({ top: 0, behavior: "smooth" });
      onSigned();
    } catch (e) {
      setError((e as Error).message);
      finishRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    } finally {
      setBusy(false);
    }
  };

  const overlay: Overlay = (n, scale, size) =>
    fields.filter((f) => f.page === n).map((f) => {
      const style: React.CSSProperties = {
        left: `${(f.box.x / size.w) * 100}%`,
        top: `${((size.h - f.box.top) / size.h) * 100}%`,
        width: `${(f.box.w / size.w) * 100}%`,
        height: `${(f.box.h / size.h) * 100}%`,
      };
      const current = started && nextField?.key === f.key;
      // Text sized to the box, so tags never spill onto the lines around them.
      const fs = Math.min(13, Math.max(7, f.box.h * scale * (f.type === "signature" ? 0.42 : 0.66)));
      if (f.type === "date")
        return <div key={f.key} className="sp-tag auto" style={style} title="Added automatically when you sign"><span style={{ fontSize: Math.max(8, 10 * scale) }}>{todayLabel()}</span></div>;
      if (f.type === "signature") {
        const ink = adopted
          ? adopted.kind === "draw"
            ? <img src={adopted.png} alt="Your signature" />
            : <span className="script" style={{ fontSize: Math.max(12, f.box.h * scale * 0.72) }}>{adopted.text}</span>
          : null;
        return (
          <button key={f.key} type="button" data-tag={f.key} className={`sp-tag sig${ink ? " filled" : ""}${current ? " cur" : ""}`} style={{ ...style, fontSize: fs }} onClick={() => open(f)} aria-label={ink ? "Change your signature" : "Sign here"}>
            {ink ?? <><PenLine size={Math.round(fs + 1)} strokeWidth={2.4} /> Sign here</>}
            {current && <Flag label="Sign" />}
          </button>
        );
      }
      const v = (values[f.key] ?? "").trim();
      const ok = !fieldError(f, v);
      return (
        <button key={f.key} type="button" data-tag={f.key} className={`sp-tag${v && ok ? " filled" : ""}${current ? " cur" : ""}`} style={{ ...style, fontSize: fs }} onClick={() => open(f)} aria-label={v ? `${f.label}: ${v}. Tap to change` : `Fill in ${f.label}`}>
          {v && ok ? <span className="val" style={{ fontSize: Math.max(8, 10 * scale) }}>{v}</span> : <><span className="req">*</span>{f.label}</>}
          {current && <Flag label="Fill in" />}
        </button>
      );
    });

  const action = !started
    ? { label: "Start", sub: "We'll take you to each spot to fill in", run: () => next() }
    : ready
      ? { label: busy ? "Signing…" : "Finish", sub: "Everything's filled in", run: submit }
      : { label: "Next", sub: `Next: ${nextField?.type === "signature" ? "your signature" : nextField?.label.toLowerCase()}`, run: () => next() };

  const topCta = useTopSlot();
  const sheetField = sheet?.kind === "field" ? inputs.find((f) => f.key === sheet.key) : undefined;

  return (
    <>
      <section className="sp-card" aria-label="Introduction">
        <div className="sp-intro">
          <div className="sp-av">P</div>
          <div>
            <h1>
              {!firm
                ? `${session.firmName} has signed. Your turn.`
                : session.forwardedBy
                  ? `Hi ${first}, ${session.forwardedBy} asked you to sign this proposal from BOLD`
                  : `Hi ${first}, Peter from BOLD sent you a proposal to sign`}
            </h1>
            <p>
              {firm
                ? "Have a read through. When you're ready, tap Start and we'll take you to each spot on the document that needs you. It takes about a minute."
                : "Check it over, then tap Start to countersign."}
            </p>
            {session.startDate && <div className="sp-start">Campaign start date <b>{session.startDate}</b></div>}
          </div>
        </div>
        <div className="sp-steps">
          <span className={`sp-step ${reviewed ? "done" : "on"}`}><i>{reviewed ? <Check size={11} strokeWidth={3} /> : 1}</i>Review</span>
          {inputs.some((f) => f.required) && (() => {
            const ok = inputs.every((f) => !f.required || !fieldError(f, values[f.key] ?? ""));
            return <span className={`sp-step ${ok ? "done" : started ? "on" : ""}`}><i>{ok ? <Check size={11} strokeWidth={3} /> : 2}</i>Your details</span>;
          })()}
          <span className={`sp-step ${adopted ? "done" : started ? "on" : ""}`}><i>{adopted ? <Check size={11} strokeWidth={3} /> : inputs.some((f) => f.required) ? 3 : 2}</i>Sign</span>
        </div>
      </section>

      {pdf ? <DocView url={pdf} title="Proposal" overlay={overlay} onReady={setPagesOk} onPageSeen={(n, t) => { setPageCount(t); setReadPages((p) => Math.max(p, n)); }} /> : (
        <div className="sp-docwrap"><div className="sp-pages"><div className="sp-page" style={{ aspectRatio: "1 / 1.414" }}><div className="ph">Loading the proposal…</div></div></div></div>
      )}

      <section ref={finishRef} className="sp-card sp-sign" aria-label={firm ? "Finish signing" : "Finish countersigning"}>
        <div className="sp-sign-head">
          <span className="ic"><PenLine size={18} /></span>
          <div>
            <h2>{ready ? "Ready to finish" : firm ? "Sign the agreement" : "Countersign"}</h2>
            <p>Signing as <b>{session.signerName}</b> · {session.signerEmail}</p>
          </div>
        </div>
        <div className="sp-body">
          <div className="sp-list">
            {fields.filter((f) => f.type !== "date" && (f.type === "signature" ? f === sigFields[0] : true)).map((f) => {
              const filled = f.type === "signature" ? !!adopted : !fieldError(f, values[f.key] ?? "") && !!(values[f.key] ?? "").trim();
              return (
                <button key={f.key} type="button" className={`sp-li${filled ? " ok" : ""}`} onClick={() => (pagesOk ? goTo(f, true) : open(f))}>
                  <i>{filled ? <Check size={13} strokeWidth={3} /> : f.type === "signature" ? <PenLine size={13} /> : <TypeIcon size={13} />}</i>
                  <span><b>{f.type === "signature" ? "Your signature" : f.label}</b>{filled ? (f.type === "signature" ? (adopted?.kind === "type" ? adopted.text : "Drawn") : values[f.key]) : f.required ? "Needed" : "Optional"} · page {f.page}</span>
                  <em>{filled ? "Change" : "Fill in"}</em>
                </button>
              );
            })}
            <div className="sp-li ok static"><i><Check size={13} strokeWidth={3} /></i><span><b>Date signed</b>{todayLabel()} · added automatically</span></div>
          </div>

          {error && <div className="sp-err" role="alert">{error}</div>}

          <button type="button" className="sp-cta blue sp-finish" disabled={busy} onClick={submit}>
            {busy ? "Signing…" : ready ? (firm ? "Finish and sign" : "Finish and countersign") : `Next: ${nextField?.type === "signature" ? "your signature" : nextField?.label.toLowerCase()}`}
          </button>
          <div className="sp-legal">
            <ShieldCheck size={15} style={{ flex: "none", marginTop: 1 }} />
            <span>Your signature, the time and your device are recorded on a signing certificate. Signing electronically is valid under the Electronic Transactions Act 1999 (Cth).</span>
          </div>
        </div>
      </section>

      {topCta && createPortal(
        <>
          <button type="button" className="sp-cta" disabled={busy} onClick={action.run}>{action.label}{action.label === "Start" && <ChevronDown size={16} />}</button>
          {firm && <MoreMenu pdf={pdf} onPick={(k) => setSheet({ kind: k })} />}
        </>,
        topCta,
      )}
      <div className="sp-dock">
        <div className="txt"><b>{!started ? "Takes about a minute" : ready ? "Ready to finish" : `${done} of ${total} done`}</b>{action.sub}</div>
        <button type="button" className={`sp-cta${ready ? " blue" : ""}`} disabled={busy} onClick={action.run}>{action.label}{action.label === "Start" && <ChevronDown size={16} />}</button>
      </div>
      {toast && <div className="sp-toast" role="status"><Check size={15} strokeWidth={3} /> {toast}</div>}

      {sheetField && (
        <FieldSheet
          key={sheetField.key}
          field={sheetField}
          initial={values[sheetField.key] ?? ""}
          last={todo.filter((f) => f.key !== sheetField.key).length === 0}
          onClose={() => setSheet(null)}
          onSave={(v) => {
            const nv = { ...values, [sheetField.key]: v };
            setValues(nv);
            setSheet(null);
            window.setTimeout(() => next({ values: nv }), 120);
          }}
        />
      )}
      {sheet?.kind === "signature" && (
        <SignatureSheet
          name={session.signerName}
          consentText={session.consentText}
          initial={adopted}
          onClose={() => setSheet(null)}
          onAdopt={(a) => {
            setAdopted(a);
            setSheet(null);
            window.setTimeout(() => next({ adopted: a }), 120);
          }}
        />
      )}
      {sheet?.kind === "question" && <QuestionSheet refValue={refValue} email={session.signerEmail} onClose={() => setSheet(null)} onSent={() => { setSheet(null); setToast("Sent. Peter will reply by email."); }} />}
      {sheet?.kind === "forward" && <ForwardSheet refValue={refValue} onClose={() => setSheet(null)} onSent={(to) => onGone({ kind: "forwarded", ...to })} />}
      {sheet?.kind === "decline" && <DeclineSheet refValue={refValue} onClose={() => setSheet(null)} onDone={() => onGone({ kind: "declined" })} />}
    </>
  );
}

function Flag({ label }: { label: string }) {
  return <span className="sp-flagtip" aria-hidden>{label}</span>;
}

function useTopSlot() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => { setEl(document.getElementById("sp-top-cta")); }, []);
  return el;
}

/** DocuSign's "Other actions": ask a question, send it on, download, decline. */
function MoreMenu({ pdf, onPick }: { pdf: string; onPick: (k: "question" | "forward" | "decline") => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const pick = (k: "question" | "forward" | "decline") => { setOpen(false); onPick(k); };
  return (
    <div className="sp-more" ref={ref}>
      <button type="button" className="sp-more-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MoreHorizontal size={18} /><span>Other actions</span>
      </button>
      {open && (
        <div className="sp-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => pick("question")}><MessageCircle size={16} /><span><b>Ask Peter a question</b>He'll reply by email</span></button>
          <button type="button" role="menuitem" onClick={() => pick("forward")}><UserPlus size={16} /><span><b>Send to someone else to sign</b>If another person signs for the firm</span></button>
          {pdf && <a role="menuitem" href={pdf} download="BOLD proposal.pdf" onClick={() => setOpen(false)}><Download size={16} /><span><b>Download PDF</b>Save or print a copy</span></a>}
          <hr />
          <button type="button" role="menuitem" className="danger" onClick={() => pick("decline")}><XCircle size={16} /><span><b>Decline to sign</b>Let Peter know it's not right</span></button>
        </div>
      )}
    </div>
  );
}

function SheetFrame({ title, sub, onClose, children }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="sp-sheet-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sp-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sp-grab" />
        <div className="sp-sheet-head">
          <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
          <button type="button" className="sp-x" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function FieldSheet({ field, initial, last, onClose, onSave }: { field: PortalField; initial: string; last: boolean; onClose: () => void; onSave: (v: string) => void }) {
  const [v, setV] = useState(initial);
  const [tried, setTried] = useState(false);
  const err = fieldError(field, v);
  const save = () => { setTried(true); if (!err) onSave(v.trim().replace(/\s+/g, " ")); };
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = window.setTimeout(() => input.current?.focus(), 60); return () => window.clearTimeout(t); }, []);
  return (
    <SheetFrame title={field.label} sub={fieldHelp(field) || undefined} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className={`sp-field${tried && err ? " missing" : ""}`}>
          <input
            ref={input}
            value={v}
            placeholder=" "
            maxLength={240}
            enterKeyHint={last ? "done" : "next"}
            autoComplete={/full_name$/.test(field.key) ? "name" : /address/i.test(field.label) ? "street-address" : /legal name/i.test(field.label) ? "organization" : /position/i.test(field.label) ? "organization-title" : "off"}
            inputMode={/ABN|ACN/.test(field.label) ? "numeric" : undefined}
            onChange={(e) => setV(e.target.value)}
          />
          <span>{field.label}{!field.required && <em> (optional)</em>}</span>
          {!err && v.trim() && <Check className="tick" size={17} strokeWidth={2.6} />}
        </label>
        {tried && err && <div className="sp-hint-err">{err}</div>}
        <div className="sp-sheet-actions">
          <button type="button" className="sp-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="sp-cta blue">{last ? "Done" : "Save and next"}</button>
        </div>
      </form>
    </SheetFrame>
  );
}

/** "Adopt your signature", as DocuSign calls it: type or draw it once, it goes on every "Sign here". */
function SignatureSheet({ name, consentText, initial, onClose, onAdopt }: { name: string; consentText: string; initial: Adopted | null; onClose: () => void; onAdopt: (a: Adopted) => void }) {
  const [mode, setMode] = useState<"type" | "draw">(initial?.kind ?? "type");
  const [typed, setTyped] = useState(initial?.kind === "type" ? initial.text : name);
  const [drawn, setDrawn] = useState<string | null>(initial?.kind === "draw" ? initial.png : null);
  const ok = mode === "type" ? typed.trim().length >= 2 : !!drawn;
  const onDrawn = useCallback((png: string | null) => setDrawn(png), []);
  return (
    <SheetFrame title="Adopt your signature" sub="It goes on the agreement wherever it says Sign here." onClose={onClose}>
      <div className="sp-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === "type"} className={mode === "type" ? "on" : ""} onClick={() => setMode("type")}><TypeIcon size={14} /> Type</button>
        <button type="button" role="tab" aria-selected={mode === "draw"} className={mode === "draw" ? "on" : ""} onClick={() => setMode("draw")}><PenLine size={14} /> Draw</button>
      </div>
      {mode === "draw" ? (
        <SignaturePad onChange={onDrawn} name={name} />
      ) : (
        <>
          <label className="sp-field" style={{ marginBottom: 10 }}>
            <input value={typed} placeholder=" " maxLength={80} autoComplete="name" onChange={(e) => setTyped(e.target.value)} />
            <span>Your full name</span>
          </label>
          <div className={`sp-pad${typed.trim() ? " inked" : ""}`}>
            <div className="sp-typed">{typed || "\u00a0"}</div>
            <div className="line" /><div className="x">×</div>
            <div className="meta">{name} · {new Date().toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}</div>
          </div>
        </>
      )}
      <p className="sp-consent-note">By tapping Adopt and sign, {consentText}</p>
      <div className="sp-sheet-actions">
        <button type="button" className="sp-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="sp-cta blue" disabled={!ok} onClick={() => onAdopt(mode === "type" ? { kind: "type", text: typed.trim() } : { kind: "draw", png: drawn! })}>Adopt and sign</button>
      </div>
    </SheetFrame>
  );
}

function useSend() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      await call(body);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, send };
}

function QuestionSheet({ refValue, email, onClose, onSent }: { refValue: string; email: string; onClose: () => void; onSent: () => void }) {
  const [text, setText] = useState("");
  const { busy, error, send } = useSend();
  return (
    <SheetFrame title="Ask Peter a question" sub={<>He'll reply to <b>{email}</b>. You can still sign afterwards.</>} onClose={onClose}>
      <label className="sp-field area">
        <textarea value={text} placeholder=" " maxLength={1500} rows={4} autoFocus onChange={(e) => setText(e.target.value)} />
        <span>Your question</span>
      </label>
      {error && <div className="sp-hint-err">{error}</div>}
      <div className="sp-sheet-actions">
        <button type="button" className="sp-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="sp-cta blue" disabled={busy || text.trim().length < 2} onClick={async () => { if (await send({ ref: refValue, action: "question", message: text })) onSent(); }}>
          <Send size={15} /> {busy ? "Sending…" : "Send to Peter"}
        </button>
      </div>
    </SheetFrame>
  );
}

function ForwardSheet({ refValue, onClose, onSent }: { refValue: string; onClose: () => void; onSent: (to: { name: string; email: string }) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const { busy, error, send } = useSend();
  const ok = name.trim().length >= 2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return (
    <SheetFrame title="Send to someone else to sign" sub="For when another person signs for the firm. They'll get their own link by email, and this link will stop working." onClose={onClose}>
      <div className="sp-grid">
        <label className="sp-field"><input value={name} placeholder=" " maxLength={120} autoComplete="off" autoFocus onChange={(e) => setName(e.target.value)} /><span>Their full name</span></label>
        <label className="sp-field"><input value={email} placeholder=" " maxLength={180} type="email" inputMode="email" autoComplete="off" onChange={(e) => setEmail(e.target.value)} /><span>Their email</span></label>
        <label className="sp-field area wide"><textarea value={note} placeholder=" " maxLength={600} rows={3} onChange={(e) => setNote(e.target.value)} /><span>Note for them <em>(optional)</em></span></label>
      </div>
      {error && <div className="sp-hint-err">{error}</div>}
      <div className="sp-sheet-actions">
        <button type="button" className="sp-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="sp-cta blue" disabled={busy || !ok} onClick={async () => { if (await send({ ref: refValue, action: "forward", to: { name: name.trim(), email: email.trim() }, message: note })) onSent({ name: name.trim(), email: email.trim() }); }}>
          <Send size={15} /> {busy ? "Sending…" : "Send"}
        </button>
      </div>
    </SheetFrame>
  );
}

function DeclineSheet({ refValue, onClose, onDone }: { refValue: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, error, send } = useSend();
  return (
    <SheetFrame title="Decline to sign" sub="This closes the proposal and lets Peter know. If something just needs changing, Ask Peter a question instead." onClose={onClose}>
      <label className="sp-field area">
        <textarea value={reason} placeholder=" " maxLength={1000} rows={4} autoFocus onChange={(e) => setReason(e.target.value)} />
        <span>Why are you declining?</span>
      </label>
      {error && <div className="sp-hint-err">{error}</div>}
      <div className="sp-sheet-actions">
        <button type="button" className="sp-ghost" onClick={onClose}>Go back</button>
        <button type="button" className="sp-cta red" disabled={busy || reason.trim().length < 2} onClick={async () => { if (await send({ ref: refValue, action: "decline", message: reason })) onDone(); }}>
          {busy ? "Declining…" : "Decline to sign"}
        </button>
      </div>
    </SheetFrame>
  );
}

/** Finger or mouse signature. Exports a trimmed PNG with a transparent background. */
function SignaturePad({ onChange, name }: { onChange: (png: string | null) => void; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [inked, setInked] = useState(false);
  const inkedRef = useRef(false);
  const ratio = useMemo(() => (typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2)), []);

  useEffect(() => {
    const c = canvas.current!;
    let lastWidth = 0;
    const size = () => {
      const w = c.clientWidth;
      // Phones fire resize when the address bar hides; only a real width change clears the pad.
      if (w === lastWidth) return;
      lastWidth = w;
      c.width = w * ratio;
      c.height = 170 * ratio;
      const ctx = c.getContext("2d")!;
      ctx.scale(ratio, ratio);
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#141a40";
      inkedRef.current = false;
      setInked(false);
      onChange(null);
    };
    size();
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, [ratio, onChange]);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const exportPng = () => {
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (data[(y * width + x) * 4 + 3]! > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
    if (maxX < 0) return onChange(null);
    const pad = 4;
    const out = document.createElement("canvas");
    out.width = maxX - minX + pad * 2;
    out.height = maxY - minY + pad * 2;
    out.getContext("2d")!.drawImage(c, minX - pad, minY - pad, out.width, out.height, 0, 0, out.width, out.height);
    onChange(out.toDataURL("image/png"));
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    inkedRef.current = false;
    setInked(false);
    onChange(null);
  };

  return (
    <div className={`sp-pad${inked ? " inked" : ""}`}>
      <canvas
        ref={canvas}
        aria-label="Signature pad"
        onPointerDown={(e) => {
          drawing.current = true;
          canvas.current!.setPointerCapture(e.pointerId);
          const ctx = canvas.current!.getContext("2d")!;
          const [x, y] = point(e);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 0.1, y + 0.1);
          ctx.stroke();
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = canvas.current!.getContext("2d")!;
          const [x, y] = point(e);
          ctx.lineTo(x, y);
          ctx.stroke();
          if (!inkedRef.current) { inkedRef.current = true; setInked(true); }
        }}
        onPointerUp={() => {
          drawing.current = false;
          if (inkedRef.current) exportPng();
        }}
      />
      <div className="line" /><div className="x">×</div>
      {!inked && <div className="hint">Sign here with your finger or mouse</div>}
      <div className="meta">{name}</div>
      {inked && <button type="button" className="sp-clear" onClick={clear}><Eraser size={13} /> Clear</button>}
    </div>
  );
}
