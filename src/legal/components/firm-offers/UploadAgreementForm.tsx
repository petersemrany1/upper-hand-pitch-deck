import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { approvedAgreementRolesFn } from "@/legal/lib/firm-offers/functions";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  MAX_AGREEMENT_BYTES,
  agreementFields,
  fieldHeight,
  applyApprovedRoles,
  fieldWidth,
  type AgreementUpload,
  type SigningParty,
  type FieldName,
  type Placement,
} from "@/legal/lib/firm-offers/uploaded-agreement";
import { detectAgreementFields } from "@/legal/lib/firm-offers/detect-agreement-fields";
import type { OfferDraft } from "@/legal/lib/firm-offers/model";
import { ProposalPdfViewer } from "./ProposalPdfViewer";
import { SigningFieldList } from "./SigningFieldList";

function asBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new Error("The file could not be read. Select it again."));
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(blob);
  });
}
type Existing = {
  layoutKey?: string;
  url: string;
  name: string;
  placements: Placement[];
  reviewPages?: number[];
};
export function UploadAgreementForm({
  initial,
  busy,
  onSave,
  onCancel,
  existing,
}: {
  initial: OfferDraft;
  busy: boolean;
  onSave: (d: OfferDraft, upload: AgreementUpload) => Promise<void> | void;
  onCancel: () => void;
  existing?: Existing;
}) {
  const previousRoles = useServerFn(approvedAgreementRolesFn);
  const [layoutKey, setLayoutKey] = useState(existing?.layoutKey);
  const [usedPrevious, setUsedPrevious] = useState(false);
  const [file, setFile] = useState<File>(),
    [url, setUrl] = useState(existing?.url ?? "");
  const [firm, setFirm] = useState(initial.firmName),
    [signer, setSigner] = useState(initial.contactName),
    [email, setEmail] = useState(initial.email);
  const [fields, setFields] = useState<Placement[]>(existing?.placements ?? []),
    [reviewPages, setReviewPages] = useState<number[]>(
      existing?.reviewPages ?? [],
    );
  const [status, setStatus] = useState<"reading" | "ready" | "saving">(
      existing ? "ready" : "reading",
    ),
    [error, setError] = useState("");
  const [active, setActive] = useState<Placement>(),
    [kind, setKind] = useState<FieldName>("firm_signature"),
    [focusPage, setFocusPage] = useState<{ page: number }>();
  const generation = useRef(0),
    viewer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    return () => {
      generation.current++;
    };
  }, []);
  useEffect(() => {
    if (!file) return;
    const source = URL.createObjectURL(file);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  const jump = (page: number) => {
    setFocusPage({ page });
    viewer.current?.scrollIntoView({ block: "start" });
  };
  async function scan(pdf: PDFDocumentProxy) {
    if (existing) return;
    const token = generation.current;
    try {
      const found = await detectAgreementFields(pdf, { firm, signer });
      if (token !== generation.current) return;
      const approved = await previousRoles({ data: found.layoutKey }).catch(
        () => [],
      );
      if (token !== generation.current) return;
      setLayoutKey(found.layoutKey);
      setUsedPrevious(approved.length > 0);
      setFields(applyApprovedRoles(found.placements, approved));
      setReviewPages(found.reviewPages);
    } catch {
      if (token !== generation.current) return;
      setError(
        "Automatic detection could not finish. Check each page and add any missing fields.",
      );
      setReviewPages(Array.from({ length: pdf.numPages }, (_, i) => i + 1));
    }
    if (token === generation.current) setStatus("ready");
  }
  function place(page: number, x: number, y: number) {
    if (!active) return;
    const p = {
      ...active,
      page,
      x: Math.max(0, Math.min(x, 1 - fieldWidth(active))),
      y: Math.max(0, Math.min(y, 1 - fieldHeight(active))),
    };
    const index = fields.indexOf(active);
    setFields(
      index < 0 ? [...fields, p] : fields.map((f, i) => (i === index ? p : f)),
    );
    setActive(undefined);
  }
  function changeSigner(field: Placement, party: SigningParty) {
    setActive(undefined);
    setFields(previous=>previous.map(p=>p===field ? {...p,party} : p));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (status !== "ready" || (!file && !existing) || active) return;
    setError("");
    setStatus("saving");
    try {
      let blob: Blob;
      if (file) blob = file;
      else {
        const response = await fetch(existing!.url);
        if (!response.ok)
          throw new Error("Reopen the saved PDF and try again.");
        blob = await response.blob();
      }
      await onSave(
        {
          applicationId: initial.applicationId,
          workflow: "call_signing",
          documentSource: "uploaded",
          firmName: firm.trim(),
          contactName: signer.trim(),
          email: email.trim(),
          mobile: initial.mobile,
          priceCents: null,
          arrangement: null,
          reminderConsent: false,
        },
        {
          name: file?.name ?? existing!.name,
          base64: await asBase64(blob),
          layoutKey,
          placements: fields,
          reviewPages,
        },
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStatus("ready");
    }
  }
  return (
    <form className="card agreement-upload" onSubmit={save}>
      <h2>{existing ? "Edit signing fields" : "Upload revised agreement"}</h2>
      <p className="muted">
        Review the highlighted fields on the original pages. You choose who
        completes each one.
      </p>
      <fieldset disabled={busy || status === "saving"}>
        {!existing && (
          <label>
            Revised agreement (PDF)
            <input
              type="file"
              accept="application/pdf,.pdf"
              required
              onChange={(e) => {
                generation.current++;
                setUrl("");
                setLayoutKey(undefined);
                setUsedPrevious(false);
                setFields([]);
                setReviewPages([]);
                setActive(undefined);
                setError("");
                setStatus("reading");
                const next = e.target.files?.[0];
                if (next && next.size > MAX_AGREEMENT_BYTES) {
                  setFile(undefined);
                  setError("Choose a PDF up to 50 MB.");
                  e.target.value = "";
                } else setFile(next);
              }}
            />
          </label>
        )}
        <div className="grid">
          <label>
            Firm
            <input
              required
              maxLength={150}
              value={firm}
              onChange={(e) => setFirm(e.target.value)}
            />
          </label>
          <label>
            Client signer
            <input
              required
              maxLength={100}
              value={signer}
              onChange={(e) => setSigner(e.target.value)}
            />
          </label>
          <label>
            Signer’s email
            <input
              required
              type="email"
              maxLength={180}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        </div>
        {url && (
          <>
            <h3>Who fills what in?</h3>
            {usedPrevious && (
              <p>
                Your previous signer choices were applied to matching fields.
                You can change them below.
              </p>
            )}
            <p role="status">
              {status === "reading"
                ? "Finding fields on the PDF…"
                : fields.length + " fields to review"}
            </p>
            {reviewPages.length > 0 && (
              <p className="notice">
                Check pages {reviewPages.join(", ")} visually. The portal could
                not read all of their contents.
              </p>
            )}
            {status !== "reading" && (
              <>
                <SigningFieldList
                  fields={fields}
                  signer={signer}
                  onPage={jump}
                  onChange={changeSigner}
                  onMove={(p) => {
                    setActive(p);
                    jump(p.page);
                  }}
                  onRemove={(p) => {
                    setFields(fields.filter((f) => f !== p));
                    setActive(undefined);
                  }}
                />
                <div className="actions">
                  <label>
                    Field to add
                    <select
                      value={kind}
                      onChange={(e) => setKind(e.target.value as FieldName)}
                    >
                      {(Object.keys(agreementFields) as FieldName[])
                        .filter((k) => !k.startsWith("bold_"))
                        .map((k) => (
                          <option key={k} value={k}>
                            {agreementFields[k][0]}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setActive({
                        id: crypto.randomUUID(),
                        field: kind,
                        party: "unassigned",
                        page: 1,
                        x: 0,
                        y: 0,
                      });
                      viewer.current?.scrollIntoView({ block: "start" });
                    }}
                  >
                    Add field
                  </button>
                </div>
              </>
            )}
            <div ref={viewer}>
              {active && (
                <p className="notice">
                  Tap the PDF where the{" "}
                  {agreementFields[active.field][0].toLowerCase()} belongs.{" "}
                  <button type="button" onClick={() => setActive(undefined)}>
                    Cancel placement
                  </button>
                </p>
              )}
              <ProposalPdfViewer
                key={url}
                url={url}
                placements={fields}
                signer={signer}
                focusPage={focusPage}
                onLoaded={scan}
                onAssign={status === "ready" ? changeSigner : undefined}
                onPlace={active ? place : undefined}
              />
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            className="primary"
            type="submit"
            disabled={!url || status !== "ready" || busy || !!active}
          >
            {status === "saving" ? "Saving…" : "Save private draft"}
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
