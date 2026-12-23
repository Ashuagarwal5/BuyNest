/** Formats integer paise as rupees, e.g. 14900 -> "₹149", 10050 -> "₹100.50", -5000 -> "-₹50". */
export function formatCurrency(paise: number): string {
  const rupees = Math.abs(paise) / 100;
  const formatted = rupees.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${paise < 0 ? '-' : ''}₹${formatted}`;
}

/** For cash entries: money in reads "+₹50", money out "-₹50". */
export const formatSigned = (paise: number): string => (paise > 0 ? `+${formatCurrency(paise)}` : formatCurrency(paise));
