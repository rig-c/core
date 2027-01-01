type ExprValue = string | boolean | null;
export interface RunContext {
  label: string;
  values: Record<string, ExprValue>;
}

function truthy(value: ExprValue): boolean {
  return value !== null && value !== false && value !== '';
}

/** GitHub's coercion when two operands differ in type: both to numbers. */
function toNumber(value: ExprValue): number {
  return value === null ? 0 : typeof value === 'boolean' ? (value ? 1 : 0) : value.trim() === '' ? 0 : Number(value);
}

/** `==` as GitHub evaluates it: strings compare ignoring case, other mixed types compare as numbers. */
function equal(a: ExprValue, b: ExprValue): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  if (typeof a === typeof b) return a === b;
  return toNumber(a) === toNumber(b);
}

/** One `${{ }}` body, evaluated for one run: string literals, the four paths, `==`, `&&`, `||` and parentheses — nothing else. */
function evaluate(body: string, run: RunContext): ExprValue {
  /** The paths the group may read; any other name is refused rather than read as null. */
  const KNOWN_PATHS = ['github.ref', 'github.event_name', 'inputs.tag', 'inputs.version'] as const;
  const tokens: string[] = [];
  const lexer = /\s*(?:('(?:[^']|'')*')|(==|&&|\|\||\(|\))|([A-Za-z_][A-Za-z0-9_.-]*)|(\S))/gy;
  // Every alternative consumes a character, and `(\S)` takes any the others do not, so only trailing space ends the scan early.
  for (let m = lexer.exec(body); m !== null; m = lexer.exec(body)) {
    const [, literal, operator, path, other] = m;
    if (other !== undefined) throw new Error(`\`${other}\`, a token this evaluator does not read`);
    if (path !== undefined && !(KNOWN_PATHS as readonly string[]).includes(path)) {
      throw new Error(`\`${path}\`, a name this evaluator does not read (it reads ${KNOWN_PATHS.join(', ')})`);
    }
    tokens.push(literal ?? operator ?? path);
  }
  let at = 0;
  const fail = (what: string): never => {
    throw new Error(`${what} at token ${at + 1} of \`${body.trim()}\``);
  };
  const primary = (): ExprValue => {
    const token = tokens[at++];
    if (token === undefined) return fail('an operand missing');
    if (token === '(') {
      const value = or();
      if (tokens[at++] !== ')') fail('an unclosed parenthesis');
      return value;
    }
    if (token.startsWith("'")) return token.slice(1, -1).replace(/''/g, "'");
    if ((KNOWN_PATHS as readonly string[]).includes(token)) return run.values[token] ?? null;
    return fail(`\`${token}\` where an operand belongs`);
  };
  const comparison = (): ExprValue => {
    let left = primary();
    while (tokens[at] === '==') {
      at++;
      left = equal(left, primary());
    }
    return left;
  };
  const and = (): ExprValue => {
    let left = comparison();
    while (tokens[at] === '&&') {
      at++;
      const right = comparison();
      left = truthy(left) ? right : left;
    }
    return left;
  };
  const or = (): ExprValue => {
    let left = and();
    while (tokens[at] === '||') {
      at++;
      const right = and();
      left = truthy(left) ? left : right;
    }
    return left;
  };
  const value = or();
  if (at !== tokens.length) fail(`\`${tokens[at]}\` left over`);
  return value;
}

/** The group string for one run: literal text, and each `${{ }}` piece evaluated and joined. */
export function groupFor(template: string, run: RunContext): string {
  return template.replace(/\$\{\{([\s\S]*?)\}\}/g, (_, body: string) => {
    const value = evaluate(body, run);
    return value === null ? '' : String(value);
  });
}
