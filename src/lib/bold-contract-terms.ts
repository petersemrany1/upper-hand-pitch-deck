// Only the preset offers from the sales pack picker can be sent by CRM reps.
// Free-form packs or changes to the price require an active admin.
export const BOLD_STANDARD_FEE = 800;
export const BOLD_STANDARD_PACKS = [
  { name: "Demo", shows: 10 },
  { name: "Starter", shows: 20 },
  { name: "Scale", shows: 50 },
] as const;

export function boldTotals(shows: number, perShowFee: number) {
  const totalExGst = shows * perShowFee;
  const gstAmount = Math.round(totalExGst / 10);
  return { totalExGst, gstAmount, totalIncGst: totalExGst + gstAmount };
}
