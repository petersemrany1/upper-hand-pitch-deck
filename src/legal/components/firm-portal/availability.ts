// Leave the existing desktop experience in place during the private pilot.
// Actual member access also requires a current server grant for the firm.
export const memberRollout = import.meta.env.VITE_FIRM_WORKSPACE === "enabled";
