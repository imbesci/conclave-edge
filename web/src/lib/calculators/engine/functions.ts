import { makeDate, calendar, moveMonths } from "@/lib/calculators/engine/dates";
import { stop } from "@/lib/calculators/engine/failure";
import { roundHalfAway, power, finite } from "@/lib/calculators/engine/numbers";
import { pmt, pv, fv } from "@/lib/calculators/engine/returns";

export const SIMPLE: Record<string, (...v: number[]) => number> = {
  abs: Math.abs,
  round: roundHalfAway,
  floor: Math.floor,
  ceil: Math.ceil,
  sqrt: (x) => {
    if (x < 0) throw stop("a negative number has no square root");
    return Math.sqrt(x);
  },
  pow: power,
  exp: (x) => finite(Math.exp(x)),
  ln: (x) => {
    if (x <= 0) throw stop("only a number above zero has a logarithm");
    return Math.log(x);
  },
  pmt: (a, b, c, d) => finite(pmt(a!, b!, c!, d)),
  pv: (a, b, c, d) => finite(pv(a!, b!, c!, d)),
  fv: (a, b, c, d) => finite(fv(a!, b!, c!, d)),
  date: makeDate,
  year: (d) => calendar(d).getUTCFullYear(),
  month: (d) => calendar(d).getUTCMonth() + 1,
  day: (d) => calendar(d).getUTCDate(),
  edate: moveMonths,
  yearfrac: (a, b) => (b! - a!) / 365,
};
