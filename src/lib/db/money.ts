/**
 * Exact half-up decimal money arithmetic (BR-23).
 * Never uses IEEE-754 floating-point arithmetic for monetary calculations.
 */

export type MoneyInput = string | number | bigint | { toString(): string };

const SCALE = 100n;

/**
 * Parse a decimal string/number/Decimal into integer minor units (piastres/halalas/cents)
 * rounded half-up to 2 decimal places.
 */
export function toMinorUnits(value: MoneyInput): bigint {
  const raw = typeof value === "number" ? value.toFixed(6) : value.toString().trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid monetary value: "${raw}"`);
  }

  const negative = raw.startsWith("-");
  const unsigned = raw.replace(/^[+-]/, "");
  const [intPart = "0", fracPart = ""] = unsigned.split(".");

  const paddedFrac = (fracPart + "000").slice(0, 3);
  const twoDigits = BigInt(paddedFrac.slice(0, 2));
  const thirdDigit = Number(paddedFrac[2]);

  let minor = BigInt(intPart) * SCALE + twoDigits;
  if (thirdDigit >= 5) {
    minor += 1n;
  }

  return negative && minor !== 0n ? -minor : minor;
}

export function fromMinorUnits(minor: bigint): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const whole = abs / SCALE;
  const cents = (abs % SCALE).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${cents}`;
}

export function roundMoney(value: MoneyInput): string {
  return fromMinorUnits(toMinorUnits(value));
}

export function addMoney(...values: MoneyInput[]): string {
  let total = 0n;
  for (const v of values) {
    total += toMinorUnits(v);
  }
  return fromMinorUnits(total);
}

export function subtractMoney(a: MoneyInput, b: MoneyInput): string {
  return fromMinorUnits(toMinorUnits(a) - toMinorUnits(b));
}

export function compareMoney(a: MoneyInput, b: MoneyInput): -1 | 0 | 1 {
  const ma = toMinorUnits(a);
  const mb = toMinorUnits(b);
  if (ma < mb) return -1;
  if (ma > mb) return 1;
  return 0;
}

export function minMoney(a: MoneyInput, b: MoneyInput): string {
  return compareMoney(a, b) <= 0 ? roundMoney(a) : roundMoney(b);
}

export function maxMoney(a: MoneyInput, b: MoneyInput): string {
  return compareMoney(a, b) >= 0 ? roundMoney(a) : roundMoney(b);
}

/**
 * Multiply a monetary amount by a decimal quantity or rate (e.g. qty * unitPrice, or amount * vatRate),
 * rounding half-up to 2 decimal places using exact BigInt scaling.
 */
export function multiplyMoney(amount: MoneyInput, factor: string | number): string {
  const amountMinor = toMinorUnits(amount);
  const factorStr = typeof factor === "number" ? factor.toString() : factor.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(factorStr)) {
    throw new Error(`Invalid factor: "${factorStr}"`);
  }

  const negFactor = factorStr.startsWith("-");
  const unsigned = factorStr.replace(/^[+-]/, "");
  const [intPart = "0", fracPart = ""] = unsigned.split(".");
  const factorScale = 10n ** BigInt(fracPart.length);
  const factorScaled = BigInt(intPart + fracPart);

  const product = (amountMinor < 0n ? -amountMinor : amountMinor) * factorScaled;
  const negative = (amountMinor < 0n) !== negFactor;

  const quotient = product / factorScale;
  const remainder = product % factorScale;
  const half = factorScale / 2n;
  const rounded = remainder * 2n >= factorScale && factorScale > 1n ? quotient + 1n : quotient;
  void half;

  const signed = negative && rounded !== 0n ? -rounded : rounded;
  return fromMinorUnits(signed);
}

export function computeLineTotals(params: {
  quantity: string | number;
  unitPrice: MoneyInput;
  vatRate: string | number;
}): { lineSubtotal: string; lineVat: string; lineTotal: string } {
  const lineSubtotal = multiplyMoney(params.unitPrice, params.quantity);
  const lineVat = multiplyMoney(lineSubtotal, params.vatRate);
  const lineTotal = addMoney(lineSubtotal, lineVat);
  return { lineSubtotal, lineVat, lineTotal };
}
