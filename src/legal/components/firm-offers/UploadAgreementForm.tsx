import { useEffect, useState } from "react";
import {
  MAX_AGREEMENT_BYTES,
  agreementFields,
  neededFields,
  type FieldName,
  type Placement,
  type AgreementUpload,
} from "@/legal/lib/firm-offers/uploaded-agreement";
import type { OfferDraft } from "@/legal/lib/firm-offers/model";
import { ProposalPdfViewer } from "./ProposalPdfViewer";

function base64File(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new Error("The file could not be read. Select it again."));
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(file);
  });
}
export function UploadAgreementForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: OfferDraft;
  busy: boolean;
  onSave: (d: OfferDraft, upload: AgreementUpload) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [url, setUrl] = useState("");
  const [signer, setSigner] = useState(initial.contactName);
  const [email, setEmail] = useState(initial.email);
  const [firm, setFirm] = useState(initial.firmName);
  const [manual, setManual] = useState(false);
  const [collect, setCollect] = useState(!!initial.collectFirmDetails);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [active, setActive] = useState<FieldName>("firm_signature");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const fields = neededFields(collect);
  const selected = fields.includes(active) ? active : fields[0];
  const mapped = placements.filter((p) => fields.includes(p.field));
  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  function place(page: number, x: number, y: number) {
    const [, , , w, h] = agreementFields[selected];
    const next = [
      ...mapped.filter((p) => p.field !== selected),
      {
        field: selected,
        page,
        x: Math.max(0, Math.min(1 - w, x)),
        y: Math.max(0, Math.min(1 - h, y)),
      },
    ];
    setPlacements(next);
    setActive(fields.find((k) => !next.some((p) => p.field === k)) ?? selected);
    setError("");
  }
  return (
    <form
      className="card agreement-upload"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!file || busy || reading) return;
        setError("");
        setReading(true);
        try {
          if (manual && mapped.length !== fields.length)
            throw new Error(
              "Place each required field on the PDF before saving.",
            );
          await onSave(
            {
              applicationId: initial.applicationId,
              workflow: "call_signing",
              documentSource: "uploaded",
              collectFirmDetails: collect,
              firmName: firm.trim(),
              contactName: signer.trim(),
              email: email.trim(),
              mobile: initial.mobile,
              priceCents: null,
              arrangement: null,
              reminderConsent: false,
            },
            {
              name: file.name,
              base64: await base64File(file),
              placements: manual ? mapped : null,
            },
          );
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setReading(false);
        }
      }}
    >
      <h2>Upload revised agreement</h2>
      <p className="muted">
        Use the PDF that contains the agreed wording and price. Saving prepares
        a private draft.
      </p>
      <fieldset disabled={busy || reading}>
        <label>
          Revised agreement (PDF)
          <input
            required
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => {
              const next = e.target.files?.[0];
              setError("");
              setPlacements([]);
              setActive("firm_signature");
              if (next && next.size > MAX_AGREEMENT_BYTES) {
                setError("Choose a PDF up to 50 MB.");
                e.target.value = "";
                setFile(undefined);
              } else setFile(next);
            }}
          />
        </label>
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
              type="email"
              required
              maxLength={180}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        </div>
        <label className="agreement-inline">
          <input
            type="checkbox"
            checked={collect}
            onChange={(e) => setCollect(e.target.checked)}
          />
          Ask the client for their legal name, ABN or ACN, and registered
          address
        </label>
        <label>
          Signing fields
          <select
            value={manual ? "place" : "append"}
            onChange={(e) => setManual(e.target.value === "place")}
          >
            <option value="append">Add a signing page automatically</option>
            <option value="place">
              Place fields on the existing signature lines
            </option>
          </select>
        </label>
        {manual ? (
          <>
            <label>
              Field to place
              <select
                value={selected}
                onChange={(e) => setActive(e.target.value as FieldName)}
              >
                {fields.map((k) => (
                  <option key={k} value={k}>
                    {agreementFields[k][0]}
                    {mapped.some((p) => p.field === k) ? " ✓" : ""}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted">
              Select a field, then tap its position on the PDF. Select it again
              to move it. {mapped.length} of {fields.length} placed.
            </p>
            {url && (
              <ProposalPdfViewer
                key={url}
                url={url}
                onPlace={place}
                placements={mapped}
              />
            )}
          </>
        ) : (
          <p className="muted">
            The client signs first. BOLD countersigns. Both signatures, names
            and signing dates have their own fields.
          </p>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            type="submit"
            className="primary"
            disabled={!file || busy || reading}
          >
            {busy || reading ? "Saving…" : "Save draft and preview"}
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
