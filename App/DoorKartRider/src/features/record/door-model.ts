/**
 * What the customer's door asks for besides the cash: the delivery code, the look at open-box items, and for a swap the
 * faulty item. The server
 * decides everything again; this only picks what to show.
 * Plain TypeScript with relative imports only: the backend's tests run this file.
 */
import { Strings } from '../../constants/strings';
import type { Delivery, TaskItem, Verification } from '../../types/rider';

export const openBoxItems = (delivery: Pick<Delivery, 'items'>): TaskItem[] => delivery.items.filter((item) => item.openBox);
export const hasOpenBox = (delivery: Pick<Delivery, 'items'>): boolean => delivery.items.some((item) => item.openBox);

/** Both items change hands in this visit: the faulty one is collected, the new one handed over. */
export const isSwap = (delivery: Pick<Delivery, 'replacement'>): boolean => (delivery.replacement?.collect.length ?? 0) > 0;

/**
 * The Delivered (or Swap completed) screen as steps: only those this order needs, the cash never before the customer
 * said yes. The new item is looked at before the faulty one is taken: if it is refused, nothing has changed hands.
 */
export type DeliveredStep = 'code' | 'openBox' | 'collect' | 'cash' | 'confirm';
export const deliveredSteps = (delivery: Pick<Delivery, 'amountDuePaise' | 'items' | 'verification' | 'replacement'>): DeliveredStep[] => [
  ...(delivery.verification ? ['code' as const] : []),
  ...(hasOpenBox(delivery) ? ['openBox' as const] : []),
  ...(isSwap(delivery) ? ['collect' as const] : []),
  ...(delivery.amountDuePaise > 0 ? ['cash' as const] : []),
  'confirm',
];

/** Whether the code is out of the way. Going on without one is only for a shop that made codes optional. */
export const isCodeDone = (verification: Verification | null, isSkipped: boolean): boolean =>
  verification === null || verification.state === 'VERIFIED' || (isSkipped && verification.rule === 'OPTIONAL');

/** What the server said about a code on this screen, and when. */
export type CheckedCode = { verification: Verification | null; at: number };

/** The newer of the list and this screen's own last answer: the shop may have helped, or the code may no longer count. */
export const latestVerification = (listed: Verification | null, listedAt: number, checked: CheckedCode | null): Verification | null =>
  (checked && checked.at >= listedAt ? checked.verification : listed);

/** The six digits from what was typed or pasted ("123 456" is fine). */
export const codeDigits = (text: string): string => text.replace(/\D/g, '').slice(0, 6);

export const RESEND_AFTER_MS = 60_000;
/**
 * Seconds until this phone offers "Send again". Counted from its own last send, not from the server's time, because a
 * phone clock that is minutes off would block the button; the server refuses one that is too early anyway.
 */
export const resendWait = (sentAt: number | null, now: number): number =>
  (sentAt === null ? 0 : Math.min(RESEND_AFTER_MS / 1000, Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000))));

/** What the rider should know before ringing the bell. Only for a delivery on its way. */
export function doorNotes(delivery: Pick<Delivery, 'orderStatus' | 'items' | 'verification' | 'replacement'>): string[] {
  if (delivery.orderStatus !== 'OUT_FOR_DELIVERY') return [];
  const { verification } = delivery;
  const isRequired = verification?.rule === 'REQUIRED';
  const code = !verification ? null
    : verification.state === 'VERIFIED' ? Strings.door.verified
      : !verification.canSend ? (isRequired ? Strings.door.noAccountRequired : Strings.door.noAccountOptional)
        : isRequired ? Strings.door.askRequired : Strings.door.askOptional;
  return [
    ...(code ? [code] : []),
    ...(hasOpenBox(delivery) ? [delivery.replacement ? Strings.swap.showItems : Strings.door.showItems] : []),
    ...(isSwap(delivery) ? [Strings.swap.doorNote] : []),
  ];
}
