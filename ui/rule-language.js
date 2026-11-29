/* The workshop accepts a small, typed subset of JavaScript expressions. Parsing
   produces the same tree for the in-lab interpreter and the exported program. */
const ruleOperators = new Map([
  ["||", [1, "boolean", "boolean", (a, b) => a || b]],
  ["&&", [2, "boolean", "boolean", (a, b) => a && b]],
  ["===", [3, "number", "boolean", (a, b) => a === b]],
  ["!==", [3, "number", "boolean", (a, b) => a !== b]],
  ["<", [4, "number", "boolean", (a, b) => a < b]],
  ["<=", [4, "number", "boolean", (a, b) => a <= b]],
  [">", [4, "number", "boolean", (a, b) => a > b]],
  [">=", [4, "number", "boolean", (a, b) => a >= b]],
  ["+", [5, "number", "number", (a, b) => a + b]],
  ["-", [5, "number", "number", (a, b) => a - b]],
  ["*", [6, "number", "number", (a, b) => a * b]],
]);
function readRule(source, names, expected = "boolean") {
  if (source.length > 220)
    throw Error(uiText("Deine Regel darf höchstens 220 Zeichen haben. Kürze den Code."));
  const tokens =
    source.match(
      /!==|===|>=|<=|&&|\|\||[a-zA-Z_][a-zA-Z0-9_]*|\d+(?:\.\d+)?|[^\s]/g,
    ) || [];
  let pos = 0;
  function primary() {
    const token = tokens[pos++];
    if (token === "(") {
      const inner = expression(1);
      if (tokens[pos++] !== ")") throw Error(uiText("Schliesse die Klammer mit )."));
      return inner;
    }
    if (token === "-") {
      const child = primary();
      if (child.type !== "number")
        throw Error(uiText("Nach dem Minus braucht es eine Zahl."));
      return {
        type: "number",
        calculate: (v) => -child.calculate(v),
        js: "(-" + child.js + ")",
      };
    }
    if (names.has(token))
      return { type: "number", calculate: (v) => v[token], js: token };
    if (token && /^\d/.test(token) && Number.isFinite(Number(token)))
      return {
        type: "number",
        calculate: () => Number(token),
        js: String(Number(token)),
      };
    if (token === "true" || token === "false")
      return { type: "boolean", calculate: () => token === "true", js: token };
    if (token && /^[a-z_]/i.test(token))
      throw Error(
        uiText(`Unbekannter Name «${token}». Die erlaubten Namen findest du unter «Was bedeuten die Zeichen?».`),
      );
    throw Error(uiText("Hier fehlt eine Zahl, ein Name aus der Liste oder eine Klammer."));
  }
  function expression(level) {
    let left = primary();
    while (pos < tokens.length) {
      const operator = tokens[pos],
        spec = ruleOperators.get(operator);
      if (!spec || spec[0] < level) break;
      pos++;
      const a = left,
        b = expression(spec[0] + 1);
      if (a.type !== spec[1] || b.type !== spec[1])
        throw Error(
          spec[1] === "number" ? uiText(`Für ${operator} brauchst du zwei Zahlen.`) : uiText(`Für ${operator} brauchst du zwei Vergleiche.`),
        );
      left = {
        type: spec[2],
        calculate: (v) => spec[3](a.calculate(v), b.calculate(v)),
        js: "(" + a.js + " " + operator + " " + b.js + ")",
      };
    }
    return left;
  }
  const tree = expression(1);
  if (pos !== tokens.length)
    throw Error(
      tokens[pos] === "="
        ? uiText("Mit === prüfst du, ob zwei Zahlen gleich sind.")
        : uiText(`Prüfe die Stelle mit «${tokens[pos]}» im Code. Die erlaubten Zeichen findest du unter «Was bedeuten die Zeichen?».`),
    );
  if (tree.type !== expected)
    throw Error(
      uiText("Deine Regel braucht einen Vergleich, damit sie Ja oder Nein ausgibt."),
    );
  return tree;
}
