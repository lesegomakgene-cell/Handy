/**
 * Getting translated words to a patient on an ordinary phone call, who can't
 * see a screen: WhatsApp or SMS, opened with the message already written.
 * The doctor reviews it and presses send in her own WhatsApp or SMS app.
 */

/**
 * A South African number in the international form WhatsApp and SMS links
 * need (27821234567), or null if it doesn't look like one.
 */
export function internationalZa(raw: string | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = `27${d.slice(1)}`;
  if (!/^\d{10,15}$/.test(d)) return null;
  // A South African number is 27 + 9 digits.
  if (d.startsWith("27") && d.length !== 11) return null;
  return d;
}

/** Opens WhatsApp (app or WhatsApp Web) with the message ready to send. */
export function whatsappLink(phone: string | undefined, text: string): string {
  const n = internationalZa(phone);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
}

/**
 * Opens the device's SMS app with the message ready to send. On a laptop this
 * needs an SMS app such as Windows Phone Link; on a cellphone it always works.
 */
export function smsLink(phone: string | undefined, text: string): string {
  const n = internationalZa(phone);
  return `sms:${n ? `+${n}` : ""}?body=${encodeURIComponent(text)}`;
}

export function openLink(href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.click();
}
