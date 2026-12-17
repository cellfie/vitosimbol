import type { TicketDto } from "@/services/pos";

function money(n: number) {
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
}

export function buildTicketHtml(t: TicketDto) {
  const width = t.paperWidthMm === 58 ? "240px" : "320px";
  const contact: string[] = [];
  if (t.showAddress && t.address) contact.push(t.address);
  if (t.showPhone && t.phone) contact.push(`Tel: ${t.phone}`);
  if (t.showWhatsapp && t.whatsapp) contact.push(`WA: ${t.whatsapp}`);

  return [
    `<html><head><title>${t.number}</title>`,
    `<style>body{font-family:Manrope,Segoe UI,sans-serif;padding:16px;max-width:${width};margin:auto}`,
    `h1{font-size:16px;margin:0 0 4px}h2{font-size:13px;margin:0 0 8px;font-weight:600}`,
    `table{width:100%;border-collapse:collapse;font-size:12px}`,
    `td{padding:4px 0;border-bottom:1px solid #ddd}.right{text-align:right}`,
    `.muted{color:#666;font-size:11px}.center{text-align:center}`,
    `</style></head><body>`,
    t.showBrandOnTicket !== false
      ? `<h1>${escapeHtml(t.headerText || t.businessName)}</h1>`
      : `<h1>${escapeHtml(t.businessName)}</h1>`,
    contact.length ? `<p class="muted center">${escapeHtml(contact.join(" · "))}</p>` : "",
    `<p class="muted">${escapeHtml(t.ticketType)} · ${escapeHtml(t.number)}</p>`,
    `<p class="muted">${new Date(t.createdAt).toLocaleString("es-AR")}</p>`,
    t.customerName ? `<p>Cliente: ${escapeHtml(t.customerName)}</p>` : "",
    `<table>`,
    ...t.lines.map((l) =>
      l.detail === "extra"
        ? `<tr><td class="muted">${escapeHtml(`${l.name} (${l.qty} ${l.unit})`)}</td><td class="right muted">${money(l.total)}</td></tr>`
        : `<tr><td>${escapeHtml(`${l.qty} ${l.unit} ${l.name}`)}</td><td class="right">${money(l.total)}</td></tr>`,
    ),
    `</table>`,
    t.discountAmount > 0
      ? `<p class="muted">Desc. ${money(t.discountAmount)}</p>`
      : "",
    (t.surchargeAmount ?? 0) > 0
      ? `<p class="muted">Interés ${money(t.surchargeAmount ?? 0)}</p>`
      : "",
    `<p><strong>Total ${money(t.total)}</strong></p>`,
    ...t.payments.flatMap((p) => {
      const main = `<p class="muted">${escapeHtml(p.method)}: ${money(p.amount)}${p.change != null ? ` · vuelto ${money(p.change)}` : ""} (${escapeHtml(p.status)})</p>`;
      return p.notes
        ? [main, `<p class="muted">${escapeHtml(p.notes)}</p>`]
        : [main];
    }),
    t.customMessage
      ? `<p class="muted center">${escapeHtml(t.customMessage)}</p>`
      : "",
    t.footerText ? `<p class="muted center">${escapeHtml(t.footerText)}</p>` : "",
    `<p class="muted center">${escapeHtml(t.footer)}</p>`,
    `<script>window.print()</script></body></html>`,
  ].join("");
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function openTicketPrint(html: string) {
  const w = window.open("", "_blank", "noopener,noreferrer,width=420,height=640");
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  return true;
}

export function openWhatsappUrl(waUrl: string) {
  window.open(waUrl, "_blank", "noopener,noreferrer");
}
