import {
  agreementFields,
  fieldParty,
  type Placement,
  type SigningParty,
} from "@/legal/lib/firm-offers/uploaded-agreement";

export function SignerSelect({
  field,
  signer,
  disabled,
  onChange,
  onPdf = false,
  label = agreementFields[field.field][0],
}: {
  field: Placement;
  signer: string;
  disabled?: boolean;
  onPdf?: boolean;
  label?: string;
  onChange: (field: Placement, party: SigningParty) => void;
}) {
  return (
    <select
      aria-label={
        label +
        " on page " +
        field.page +
        (onPdf ? " on the PDF assigned to" : " assigned to")
      }
      value={fieldParty(field)}
      disabled={disabled}
      onChange={(e) => onChange(field, e.target.value as SigningParty)}
    >
      <option value="unassigned">Choose signer</option>
      <option value="firm">{signer || "Client"}</option>
      <option value="peter">Peter Semrany</option>
    </select>
  );
}

export function SigningFieldList({
  fields,
  signer,
  onPage,
  disabled,
  onChange,
  onMove,
  onRemove,
}: {
  fields: Placement[];
  signer: string;
  onPage?: (page: number) => void;
  disabled?: boolean;
  onChange?: (p: Placement, party: SigningParty) => void;
  onMove?: (p: Placement) => void;
  onRemove?: (p: Placement) => void;
}) {
  const pages = [...new Set(fields.map((p) => p.page))].sort((a, b) => a - b);
  return (
    <div className="signing-field-list">
      {pages.map((page) => (
        <section key={page}>
          <h3>
            {onPage ? (
              <button type="button" onClick={() => onPage(page)}>
                View page {page}
              </button>
            ) : (
              "Page " + page
            )}
          </h3>
          {fields
            .filter((p) => p.page === page)
            .map((p) => {
              const label = agreementFields[p.field][0],
                party = fieldParty(p);
              const sameLabel = fields
                .filter(
                  (other) =>
                    other.page === page &&
                    agreementFields[other.field][0] === label,
                )
                .sort((a, b) =>
                  Math.abs(a.y - b.y) < 0.006 ? a.x - b.x : a.y - b.y,
                );
              const sideBySide =
                sameLabel.length === 2 &&
                Math.abs(sameLabel[0].y - sameLabel[1].y) < 0.006;
              const index = sameLabel.indexOf(p);
              const rowLabel =
                sameLabel.length === 1
                  ? label
                  : sideBySide
                    ? label + (index === 0 ? " (left)" : " (right)")
                    : label +
                      " (" +
                      (index + 1) +
                      " of " +
                      sameLabel.length +
                      ")";
              return (
                <div className="signing-field-row" key={p.id ?? p.field}>
                  <span>{rowLabel}</span>
                  {onChange ? (
                    <SignerSelect
                      field={p}
                      label={rowLabel}
                      signer={signer}
                      disabled={disabled}
                      onChange={onChange}
                    />
                  ) : (
                    <strong>
                      {party === "firm"
                        ? signer
                        : party === "peter"
                          ? "Peter Semrany"
                          : "Choose signer"}
                    </strong>
                  )}
                  {onMove && (
                    <button type="button" onClick={() => onMove(p)}>
                      Move
                    </button>
                  )}
                  {onRemove && (
                    <button
                      type="button"
                      aria-label={"Remove " + label + " on page " + page}
                      onClick={() => onRemove(p)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              );
            })}
        </section>
      ))}
    </div>
  );
}
