import { formatRoDate, type RenderedEmail } from "../_shared/subscription-email-templates.ts";

export interface ReminderChild {
  id: string;
  firstName: string;
}

export interface ReminderContext {
  children: ReminderChild[];
  deleteAfter: string;
  siteUrl: string;
}

const PRIVACY_URL = "https://motionromania.ro/confidentialitate";

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function firstNameOf(name: string | null): string {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first || "copilul tău";
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} și ${names[names.length - 1]}`;
}

export function childPageUrl(siteUrl: string, childId: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/account/child/${encodeURIComponent(childId)}`;
}

export function renderHealthReminder(context: ReminderContext): RenderedEmail {
  const names = context.children.map((child) => child.firstName);
  const date = formatRoDate(context.deleteAfter);
  const several = names.length > 1;
  const owners = several ? `copiilor ${joinNames(names)}` : `lui ${names[0]}`;
  const subject = `Datele de sănătate ale ${owners} se șterg pe ${date}`;
  const intro =
    "Pentru siguranța copiilor, am schimbat felul în care păstrăm datele de sănătate în Motion România: alergiile, afecțiunile și restricțiile alimentare apar acum la antrenori doar dacă părintele își dă acordul separat.";
  const saved =
    `Pentru ${joinNames(names)} avem salvate astfel de date de dinainte de schimbare. Până nu îți dai acordul, antrenorii nu le mai văd.`;
  const consent = several
    ? "Dacă vrei ca antrenorii să le vadă în continuare, intră în cont și apasă Dau acordul pe fișa fiecărui copil:"
    : "Dacă vrei ca antrenorii să le vadă în continuare, intră în cont și apasă Dau acordul pe fișa copilului:";
  const deletion =
    `Dacă nu faci nimic, datele se șterg definitiv pe ${date}. ${several ? "Copiii rămân înscriși" : "Copilul rămâne înscris"}, iar tu poți completa din nou datele oricând.`;
  const safety = "Dacă e ceva important pentru siguranța copilului, spune-i și direct antrenorului.";
  const links = context.children.map((child) => ({
    label: several ? `Deschide fișa lui ${child.firstName}` : "Deschide fișa copilului",
    url: childPageUrl(context.siteUrl, child.id),
  }));

  const paragraph = (html: string) =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:22px;color:#334155">${html}</p>`;
  const html = [
    '<div style="background:#f1f5f9;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#0f172a">',
    '<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px 24px">',
    '<p style="margin:0 0 20px;font-size:18px;font-weight:700">Motion <span style="color:#2563eb">România</span></p>',
    paragraph("Bună ziua,"),
    paragraph(escapeHtml(intro)),
    paragraph(escapeHtml(saved)),
    '<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:22px;color:#334155">',
    `<li style="margin:0 0 8px">${escapeHtml(consent).replace("Dau acordul", "<strong>Dau acordul</strong>")} ${
      links.map((link) => `<a href="${escapeHtml(link.url)}" style="color:#2563eb">${escapeHtml(link.label)}</a>`)
        .join(", ")
    }</li>`,
    `<li>${escapeHtml(deletion).replace(escapeHtml(date), `<strong>${escapeHtml(date)}</strong>`)}</li>`,
    "</ul>",
    paragraph(escapeHtml(safety)),
    paragraph("Echipa Motion România"),
    `<p style="margin:0;font-size:13px;line-height:20px;color:#475569">TITUS CLUB SWIM&amp;FUN S.R.L. · office@motionromania.ro · <a href="${PRIVACY_URL}" style="color:#475569">Politica de confidențialitate</a></p>`,
    "</div>",
    "</div>",
  ].join("\n");

  const text = [
    "Bună ziua,",
    "",
    intro,
    "",
    saved,
    "",
    `- ${consent}`,
    ...links.map((link) => `  ${link.label}: ${link.url}`),
    `- ${deletion}`,
    "",
    safety,
    "",
    "Echipa Motion România",
    `TITUS CLUB SWIM&FUN S.R.L. · office@motionromania.ro · Politica de confidențialitate: ${PRIVACY_URL}`,
  ].join("\n");

  return { subject, html, text };
}
