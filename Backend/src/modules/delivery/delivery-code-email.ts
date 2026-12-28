/**
 * The delivery code email, laid out like the sign-in code email (accounts/otp-email.ts): the subject never contains the
 * code (it would show on a locked phone), and the code stands alone as plain digits. The wording differs on purpose:
 * a sign-in code is never shared, this one is read out to the person at the door, but only once the goods are there.
 */
export type DeliveryCodeEmailInput = { code: string; orderNumber: string; expiryMinutes: number };

const NAVY = '#0B2147';
const BLUE = '#0A4FC4';
const MUTED = '#5B6475';
const LINE = '#E3E8F0';

export function deliveryCodeEmail({ code, orderNumber, expiryMinutes }: DeliveryCodeEmailInput) {
  if (!/^\d{6}$/.test(code)) throw new Error('A delivery code must be exactly six digits');
  if (!/^[A-Za-z0-9-]+$/.test(orderNumber)) throw new Error('Unexpected order number');
  const minutes = `${expiryMinutes} ${expiryMinutes === 1 ? 'minute' : 'minutes'}`;
  const subject = `Your delivery code for order ${orderNumber}`;
  const text = [
    `Your DoorKart order ${orderNumber} is at the door. Your delivery code:`,
    '',
    code,
    '',
    `It works for ${minutes}.`,
    'Read it to the delivery person only when your order is in front of you.',
    '',
    'Never give this code to anyone on the phone. If nobody is at your door, do not share it and call the shop.',
  ].join('\n');
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;padding:0;background:#F4F6FA;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6FA;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#FFFFFF;border:1px solid ${LINE};border-radius:16px;font-family:Arial,Helvetica,sans-serif;">
<tr><td style="padding:24px 24px 8px 24px;font-size:22px;font-weight:700;color:${BLUE};">DoorKart</td></tr>
<tr><td style="padding:8px 24px 0 24px;font-size:16px;line-height:24px;color:${NAVY};">Your order ${orderNumber} is at the door. Your delivery code is:</td></tr>
<tr><td style="padding:16px 24px;">
<div style="background:#EEF3FC;border-radius:12px;padding:16px;text-align:center;font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:700;letter-spacing:8px;color:${NAVY};">${code}</div>
</td></tr>
<tr><td style="padding:0 24px;font-size:15px;line-height:22px;color:${NAVY};">It works for <strong>${minutes}</strong>. Read it to the delivery person <strong>only when your order is in front of you</strong>.</td></tr>
<tr><td style="padding:16px 24px 24px 24px;font-size:13px;line-height:20px;color:${MUTED};border-top:1px solid ${LINE};">Never give this code to anyone on the phone. If nobody is at your door, do not share it and call the shop.</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
  return { subject, text, html };
}
