const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function toPersianDigits(value: string): string {
  return value.replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

/**
 * D01 presentation formatter for existing menu cards only.
 * Stored/API values remain exact integer Toman (e.g. 190000), while the
 * existing public menu UI displays abbreviated thousands (e.g. ۱۹۰ + تومان).
 */
export function formatMenuCardPrice(priceToman: number): string {
  if (!Number.isInteger(priceToman) || priceToman < 0) {
    throw new RangeError('priceToman must be a non-negative integer.');
  }
  if (priceToman >= 1000 && priceToman % 1000 === 0) {
    return toPersianDigits(String(priceToman / 1000));
  }
  return toPersianDigits(String(priceToman));
}
