import {
  buildWhatsappUrl,
  normalizeArgentinaPhone,
  renderTemplate,
  type WhatsappTemplateCode,
} from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";
import { ensureSettingsDefaults } from "../settings/settings.service.js";

function money(n: number) {
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
}

function formatDate(d: Date) {
  return d.toLocaleDateString("es-AR");
}

async function getActiveTemplate(code: WhatsappTemplateCode) {
  await ensureSettingsDefaults();
  const template = await prisma.whatsappTemplate.findUnique({ where: { code } });
  if (!template || !template.isActive) {
    throw new AppError(404, "WA_TEMPLATE_INACTIVE", `Plantilla WhatsApp ${code} no disponible`);
  }
  return template;
}

function composePayload(
  template: { code: string; name: string; body: string },
  vars: Partial<Record<string, string>>,
  rawPhone?: string | null,
) {
  const message = renderTemplate(template.body, vars);
  const phoneDigits = normalizeArgentinaPhone(rawPhone);
  return {
    templateCode: template.code as WhatsappTemplateCode,
    templateName: template.name,
    phone: rawPhone?.trim() || null,
    phoneDigits,
    message,
    waUrl: phoneDigits ? buildWhatsappUrl(phoneDigits, message) : null,
    missingPhone: !phoneDigits,
  };
}

export async function composeSaleWhatsapp(
  saleId: string,
  opts: { phone?: string; actorId: string; ip?: string | null },
) {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: {
      items: true,
      customer: { select: { id: true, phone: true, name: true, currentBalance: true } },
    },
  });
  if (!sale) throw new AppError(404, "SALE_NOT_FOUND", "Venta no encontrada");

  const template = await getActiveTemplate("SALE");
  const phone =
    opts.phone?.trim() ||
    sale.customer?.phone ||
    null;
  const productos = sale.items
    .map((i) => `${toNumber(i.quantity)}x ${i.productName}`)
    .join(", ");
  const payload = composePayload(
    template,
    {
      "{cliente}": sale.customerName || sale.customer?.name || "Cliente",
      "{numero_venta}": sale.number,
      "{fecha}": formatDate(sale.createdAt),
      "{productos}": productos || "-",
      "{total}": money(toNumber(sale.total)),
      "{saldo}": sale.customer
        ? money(toNumber(sale.customer.currentBalance))
        : money(0),
      "{estado_pedido}": sale.status,
    },
    phone,
  );

  await writeAuditLog({
    actorId: opts.actorId,
    action: "messaging.whatsapp.compose",
    entityType: "sale",
    entityId: sale.id,
    summary: `Compose WA venta ${sale.number}${payload.missingPhone ? " (sin teléfono)" : ""}`,
    metadata: { templateCode: "SALE", missingPhone: payload.missingPhone },
    ipAddress: opts.ip,
  });

  return payload;
}

export async function composeCustomerWhatsapp(
  customerId: string,
  opts: {
    phone?: string;
    templateCode?: "DEBT" | "THANKS";
    actorId: string;
    ip?: string | null;
  },
) {
  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Cliente no encontrado");

  const balance = toNumber(customer.currentBalance);
  const code: "DEBT" | "THANKS" =
    opts.templateCode ?? (balance > 0 ? "DEBT" : "THANKS");
  const template = await getActiveTemplate(code);
  const phone = opts.phone?.trim() || customer.phone || null;

  const payload = composePayload(
    template,
    {
      "{cliente}": customer.name,
      "{numero_venta}": "-",
      "{fecha}": formatDate(new Date()),
      "{productos}": "-",
      "{total}": money(0),
      "{saldo}": money(balance),
      "{estado_pedido}": "-",
    },
    phone,
  );

  await writeAuditLog({
    actorId: opts.actorId,
    action: "messaging.whatsapp.compose",
    entityType: "customer",
    entityId: customer.id,
    summary: `Compose WA cliente ${customer.code} (${code})`,
    metadata: { templateCode: code, missingPhone: payload.missingPhone },
    ipAddress: opts.ip,
  });

  return payload;
}
