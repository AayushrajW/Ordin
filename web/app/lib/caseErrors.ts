/**
 * What a refused case registration says, wherever the new-case form sits (the home page,
 * the upload page). One list, so the two cannot drift apart.
 */
export const CASE_REGISTRATION_ERRORS: Record<string, string> = {
  badreference: "A case reference needs 3 to 64 characters. Nothing was registered.",
  referenceused: "That reference is already in use. Nothing was registered.",
  rankbelow: "An IT Act case is investigated by an Inspector or above (IT Act 2000, s.78), and registering it would make you its investigator. Ask the station writer or the SHO to register it. Nothing was registered.",
  unreadablecase: "You could not open a case registered like that - a sealed case needs sealed-records clearance. Nothing was registered.",
  refused: "That was refused. Nothing was registered.",
  viewingas: "You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes.",
  postmaynot: "Your post does not register cases. A writer, investigating officer or station house officer does.",
  input: "That request looked wrong. Nothing was registered.",
  session: "Your session has ended. Sign in again.",
  unreachable: "The API did not respond.",
};
