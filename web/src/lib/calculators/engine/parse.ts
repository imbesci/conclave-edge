export const MAX_NODES = 240;
export const MAX_DEPTH = 24;
export type Node =
  | { k: "num"; v: number }
  | { k: "bool"; v: boolean }
  | { k: "text"; v: string }
  | { k: "name"; v: string }
  | { k: "period" }
  | { k: "periods" }
  | { k: "neg"; a: Node }
  | { k: "op"; op: string; a: Node; b: Node }
  | { k: "call"; fn: string; args: Node[] };
type Token = { kind: "num"; v: number } | { kind: "name" | "op" | "text"; v: string };
const TOKEN =
  /\s*(?:((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(\s*%|\s?bps\b)?|([A-Za-z_][A-Za-z0-9_]*)|"([^"]*)"|'([^']*)'|(\*\*|==|!=|<>|<=|>=|[-+*/^(),=<>]))/y;
const TIDY: Record<string, string> = {
  "×": "*",
  "÷": "/",
  "−": "-",
  "–": "-",
  "≤": "<=",
  "≥": ">=",
  "≠": "!=",
  "“": '"',
  "”": '"',
};
const SAME_OP: Record<string, string> = { "**": "^", "==": "=", "<>": "!=" };
const COMPARE = new Set(["=", "!=", "<", "<=", ">", ">="]);
export const FLEXIBLE = new Set(["sum", "avg", "min", "max"]);
const FUNCTIONS = new Set(
  (
    "if and or not prev sum avg min max abs round floor ceil sqrt pow exp ln npv irr xirr pmt pv fv at first last lookup " +
    "date year month day edate yearfrac"
  ).split(" "),
);
function tokens(text: string): Token[] {
  const src = text.replace(/[×÷−–≤≥≠“”]/g, (c) => TIDY[c]!).trimEnd();
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const m = TOKEN.exec(src);
    if (!m) throw new Error("can't read the formula");
    if (m[1] !== undefined) {
      const unit = (m[2] ?? "").trim();
      const v = Number(m[1]);
      out.push({ kind: "num", v: unit === "%" ? v / 100 : unit === "bps" ? v / 10000 : v });
    } else if (m[3] !== undefined) out.push({ kind: "name", v: m[3].toLowerCase() });
    else if (m[6] !== undefined) out.push({ kind: "op", v: SAME_OP[m[6]] ?? m[6] });
    else out.push({ kind: "text", v: m[4] ?? m[5] ?? "" });
  }
  return out;
}

function tokenReader(toks: Token[]) {
  let i = 0;
  let nodes = 0;
  let depth = 0;
  const isOp = (...ops: string[]) => toks[i]?.kind === "op" && ops.includes(toks[i]!.v as string);
  return {
    isOp,
    isWord: (w: string) => toks[i]?.kind === "name" && toks[i]!.v === w,
    take: () => toks[i++],
    left: () => i < toks.length,
    made: <T extends Node>(n: T): T => {
      if (++nodes > MAX_NODES) throw new Error("the formula is too long");
      return n;
    },
    deeper: <T>(f: () => T): T => {
      if (++depth > MAX_DEPTH) throw new Error("the formula is nested too deeply");
      const out = f();
      depth--;
      return out;
    },
    close: () => {
      if (!isOp(")")) throw new Error("a bracket is missing");
      i++;
    },
  };
}
type TokenReader = ReturnType<typeof tokenReader>;

function parseCall(reader: TokenReader, fn: string, expression: () => Node): Node {
  const { isOp, take, made, close } = reader;
  if (!FUNCTIONS.has(fn)) throw new Error(`there is no function ${fn}`);
  take();
  const args: Node[] = [];
  if (!isOp(")")) {
    args.push(expression());
    while (isOp(",")) {
      take();
      args.push(expression());
    }
  }
  close();
  return made({ k: "call", fn, args });
}

function parseAtom(reader: TokenReader, expression: () => Node): Node {
  const { isOp, take, made, close } = reader;
  const t = take();
  if (!t) throw new Error("the formula ends too early");
  if (t.kind === "num") return made({ k: "num", v: t.v });
  if (t.kind === "text") return made({ k: "text", v: t.v });
  if (t.kind === "op") {
    if (t.v !== "(") throw new Error(`didn't expect ${t.v}`);
    const inner = expression();
    close();
    return inner;
  }
  if (isOp("(")) return parseCall(reader, t.v, expression);
  if (t.v === "true" || t.v === "false") return made({ k: "bool", v: t.v === "true" });
  if (t.v === "period" || t.v === "periods") return made({ k: t.v });
  return made({ k: "name", v: t.v });
}

export function parse(text: string): Node {
  const reader = tokenReader(tokens(text.trim().replace(/^=/, "")));
  const { isOp, isWord, take, made, deeper } = reader;
  const either = (word: string, next: () => Node) => (): Node => {
    let left = next();
    while (isWord(word)) {
      take();
      left = made({ k: "call", fn: word, args: [left, next()] });
    }
    return left;
  };
  const chain = (ops: string[], next: () => Node) => (): Node => {
    let left = next();
    while (isOp(...ops)) {
      const op = take()!.v as string;
      left = made({ k: "op", op, a: left, b: next() });
    }
    return left;
  };
  const power = (): Node => {
    const base = parseAtom(reader, expression);
    if (!isOp("^")) return base;
    take();
    const minus = isOp("-");
    if (minus) take();
    const exponent = parseAtom(reader, expression);
    return made({ k: "op", op: "^", a: base, b: minus ? made({ k: "neg", a: exponent }) : exponent });
  };
  const signed = (): Node => {
    if (!isOp("-", "+")) return power();
    const minus = take()!.v === "-";
    const inner = deeper(signed);
    return minus ? made({ k: "neg", a: inner }) : inner;
  };
  const addition = chain(["+", "-"], chain(["*", "/"], signed));
  const comparison = (): Node => {
    const left = addition();
    if (!isOp(...COMPARE)) return left;
    const op = take()!.v as string;
    return made({ k: "op", op, a: left, b: addition() });
  };
  const negation = (): Node => {
    if (!isWord("not")) return comparison();
    take();
    return made({ k: "call", fn: "not", args: [deeper(negation)] });
  };
  const disjunction = either("or", either("and", negation));
  function expression(): Node {
    return deeper(disjunction);
  }
  const tree = expression();
  if (reader.left()) throw new Error("the formula has something left over");
  return tree;
}
