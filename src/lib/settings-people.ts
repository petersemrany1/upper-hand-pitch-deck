// The verified login alias is shared with the Legal account migration.
const loginAliases: Record<string, string> = {
  "nina@bold-marketing.com.au": "sinclair.nina1@gmail.com",
};

export function portalLoginEmail(value: string | null | undefined) {
  const email = value?.trim().toLowerCase() ?? "";
  return loginAliases[email] ?? email;
}

type NamedAccount = { id: string; name: string; email: string | null };
export function peopleByLogin<H extends NamedAccount, L extends NamedAccount>(
  hair: H[],
  legal: L[],
) {
  type Person = {
    key: string;
    name: string;
    email: string;
    hair?: H;
    legal?: L;
  };
  const people: Person[] = [];
  const counts = (accounts: NamedAccount[]) => {
    const map = new Map<string, number>();
    for (const account of accounts) {
      const email = portalLoginEmail(account.email);
      map.set(email, (map.get(email) ?? 0) + 1);
    }
    return map;
  };
  const hc = counts(hair),
    lc = counts(legal);
  const byLogin = new Map<string, Person>();
  for (const h of hair) {
    const email = portalLoginEmail(h.email);
    const p = {
      key: "hair-" + h.id,
      name: h.name || h.email || "Unnamed account",
      email: h.email ?? "",
      hair: h,
    };
    people.push(p);
    if (email && hc.get(email) === 1 && lc.get(email) === 1)
      byLogin.set(email, p);
  }
  for (const l of legal) {
    const p = byLogin.get(portalLoginEmail(l.email));
    if (p) p.legal = l;
    else
      people.push({
        key: "legal-" + l.id,
        name: l.name || l.email || "Unnamed account",
        email: l.email ?? "",
        legal: l,
      });
  }
  return people.sort(
    (a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key),
  );
}
