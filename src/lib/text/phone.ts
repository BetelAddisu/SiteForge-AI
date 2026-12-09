/**
 * Is this run of digits a phone number? Shared by the template text fill and the pasted-profile
 * reader. Year ranges ("1998 - 2024"), dates ("12.05.2024") and opening hours ("09.00 - 18.00")
 * look like phone numbers to a simple pattern; they are not.
 */
export function isPhoneLike(m: string): boolean {
  const digits = m.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  // Opening hours: 9:00 - 18:00, 09.00–18.00
  if (/\d{1,2}[.:]\d{2}\s*[-–—]\s*\d{1,2}[.:]\d{2}/.test(m)) return false;
  const groups = m.split(/\D+/).filter(Boolean);
  // Years and dates: every group is a year (19xx/20xx) or a day/month (1–2 digits), with at least one year.
  const isYear = (g: string) => /^(19|20)\d\d$/.test(g);
  if (groups.some(isYear) && groups.every((g) => isYear(g) || g.length <= 2)) return false;
  return true;
}
