import {
  agreementFields,
  fieldParty,
  type Placement,
} from "@/legal/lib/firm-offers/uploaded-agreement";

export function SigningFieldList({
  fields,
  signer,
  onPage,
  onChange,
  onMove,
  onRemove,
}: {
  fields: Placement[];
  signer: string;
  onPage?: (page: number) => void;
  onChange?: (p: Placement, party: Placement["party"]) => void;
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
              return (
                <div className="signing-field-row" key={p.id ?? p.field}>
                  <span>{label}</span>
                  {onChange ? (
                    <select
                      aria-label={label + " on page " + p.page + " assigned to"}
                      value={party}
                      onChange={(e) =>
                        onChange(p, e.target.value as Placement["party"])
                      }
                    >
                      <option value="unassigned">Choose signer</option>
                      <option value="firm">{signer || "Client"}</option>
                      <option value="peter">Peter Semrany</option>
                    </select>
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
