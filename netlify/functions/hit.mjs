import { createHitHandler } from "../../_server/visits.mjs";

export default createHitHandler();
// Netlify enforces the limit at its edge; the function never sees or stores the address.
export const config = { path: "/api/hit", rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] } };
