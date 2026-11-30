/* The lab interprets a bounded subset of JavaScript. Only parsed numeric
   literals, identifiers and operators enter an exported function. */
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
  ["/", [6, "number", "number", (a, b) => a / b]],
]);
const reservedRuleNames = new Set(
  ("arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield " +
  "Math NaN Infinity undefined globalThis constructor prototype Object Function Boolean Symbol Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError ArrayBuffer SharedArrayBuffer DataView BigInt Date RegExp Array Number String Map Set WeakMap WeakSet WeakRef FinalizationRegistry Promise Proxy Reflect JSON Atomics Intl WebAssembly Float16Array Float32Array Float64Array Int8Array Int16Array Int32Array Uint8Array Uint8ClampedArray Uint16Array Uint32Array BigInt64Array BigUint64Array decodeURI decodeURIComponent encodeURI encodeURIComponent isFinite isNaN parseFloat parseInt escape unescape window self document navigator console alert confirm prompt fetch URL").split(" "),
);
const ruleNumber = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
function readRule(source, names, expected = "boolean") {
  if (source.length > 600)
    throw Error(uiText("Dein Programm darf höchstens 600 Zeichen haben. Kürze den Code."));
  const tokens = source.match(/!==|===|>=|<=|&&|\|\||[a-zA-Z_][a-zA-Z0-9_]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[^\s]/g) || [];
  // Each numeric node carries a conservative upper bound on its absolute
  // value. Input bounds come from the case. This also bounds chained locals.
  const bounds = names instanceof Map ? new Map(names)
    : new Map([...names].map(name => [name, 1_000_000]));
  const steps = [];
  const localSignatures = new Map();
  let references = new Set();
  let pos = 0;
  function numeric(js, bound, calculate) {
    if (!Number.isFinite(bound) || bound > Number.MAX_SAFE_INTEGER)
      throw Error(uiText("Diese Rechnung wird zu gross. Verwende kleinere Zahlen oder weniger Rechenschritte."));
    return {type: "number", js, bound, calculate};
  }
  function primary() {
    const token = tokens[pos++];
    if (token === "(") {
      const inner = expression(1);
      if (tokens[pos++] !== ")") throw Error(uiText("Schliesse die Klammer mit )."));
      return inner;
    }
    if (token === "-") {
      const child = primary();
      if (child.type !== "number") throw Error(uiText("Nach dem Minus braucht es eine Zahl."));
      return numeric("(-" + child.js + ")", child.bound, values => -child.calculate(values));
    }
    if (token === "Math") {
      const dot = tokens[pos++], method = tokens[pos++];
      if (dot !== "." || !["min", "max"].includes(method) || tokens[pos++] !== "(")
        throw Error(uiText("Verwende Math.min(a, b) oder Math.max(a, b) mit zwei Zahlen."));
      const a = expression(1);
      if (tokens[pos++] !== ",")
        throw Error(uiText("Trenne die beiden Zahlen mit einem Komma."));
      const b = expression(1);
      if (tokens[pos++] !== ")" || a.type !== "number" || b.type !== "number")
        throw Error(uiText("Verwende Math.min(a, b) oder Math.max(a, b) mit zwei Zahlen."));
      const operation = method === "min" ? Math.min : Math.max;
      return numeric("Math." + method + "(" + a.js + ", " + b.js + ")", Math.max(a.bound, b.bound),
        values => operation(a.calculate(values), b.calculate(values)));
    }
    if (bounds.has(token)) {
      if (localSignatures.has(token)) references.add(token);
      return numeric(token, bounds.get(token), values => values[token]);
    }
    if (token && ruleNumber.test(token)) {
      const value = Number(token);
      return numeric(String(value), value, () => value);
    }
    if (token === "true" || token === "false")
      return {type: "boolean", calculate: () => token === "true", js: token};
    if (token && /^[a-z_]/i.test(token))
      throw Error(uiText(`Unbekannter Name «${token}». Die erlaubten Namen findest du unter «Was bedeuten die Zeichen?».`));
    throw Error(uiText("Hier fehlt eine Zahl, ein Name aus der Liste oder eine Klammer."));
  }
  function expression(level) {
    let left = primary();
    while (pos < tokens.length) {
      const operator = tokens[pos], spec = ruleOperators.get(operator);
      if (!spec || spec[0] < level) break;
      pos++;
      const a = left;
      if (operator === "/" && (!ruleNumber.test(tokens[pos]) || !(Number(tokens[pos]) > 0)))
        throw Error(uiText("Teile durch eine feste Zahl grösser als null, zum Beispiel durch 10."));
      const b = expression(spec[0] + 1);
      if (a.type !== spec[1] || b.type !== spec[1])
        throw Error(spec[1] === "number" ? uiText(`Für ${operator} brauchst du zwei Zahlen.`) : uiText(`Für ${operator} brauchst du zwei Vergleiche.`));
      const js = "(" + a.js + " " + operator + " " + b.js + ")";
      const calculate = values => spec[3](a.calculate(values), b.calculate(values));
      if (spec[2] === "boolean") left = {type: "boolean", js, calculate};
      else {
        const bound = operator === "/" ? a.bound / b.bound : operator === "*" ? a.bound * b.bound : a.bound + b.bound;
        left = numeric(js, bound, calculate);
      }
    }
    if (level === 1 && tokens[pos] === "?") {
      pos++;
      const condition = left;
      const yes = expression(1);
      if (tokens[pos++] !== ":") throw Error(uiText("Nach dem ersten Wert der Auswahl fehlt ein Doppelpunkt."));
      const no = expression(1);
      if (condition.type !== "boolean" || yes.type !== "number" || no.type !== "number")
        throw Error(uiText("Schreibe zuerst einen Vergleich. Nach ? und : kommt je eine Zahl oder Rechnung."));
      return numeric("(" + condition.js + " ? " + yes.js + " : " + no.js + ")", Math.max(yes.bound, no.bound),
        values => condition.calculate(values) ? yes.calculate(values) : no.calculate(values));
    }
    return left;
  }
  while (tokens[pos] === "const") {
    if (steps.length === 4) throw Error(uiText("Verwende höchstens vier benannte Rechenschritte."));
    pos++;
    const name = tokens[pos++];
    if (!name || !/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/.test(name) || reservedRuleNames.has(name) || name in Object.prototype || bounds.has(name))
      throw Error(uiText("Wähle einen neuen Namen mit höchstens 24 Zeichen. Beginne mit einem Buchstaben."));
    if (tokens[pos++] !== "=") throw Error(uiText("Schreibe nach dem Namen ein Gleichheitszeichen und eine Rechnung."));
    references = new Set();
    const calculation = expression(1);
    if (calculation.type !== "number") throw Error(uiText("Ein benannter Rechenschritt muss eine Zahl ergeben."));
    if (tokens[pos++] !== ";") throw Error(uiText("Schliesse jeden const-Schritt mit einem Strichpunkt ab."));
    // A caption can depend on an earlier calculation even when the local
    // name and the final expression both survive a pupil's edit.
    const signature = JSON.stringify([calculation.js, ...[...references].map(ref => localSignatures.get(ref))]);
    steps.push({name, calculation, signature});
    localSignatures.set(name, signature);
    bounds.set(name, calculation.bound);
  }
  if (tokens[pos] === "return") pos++;
  else if (steps.length) throw Error(uiText("Schreibe vor den abschliessenden Vergleich return."));
  const result = expression(1);
  if (tokens[pos] === ";") pos++;
  if (pos !== tokens.length)
    throw Error(tokens[pos] === "=" ? uiText("Mit === prüfst du, ob zwei Zahlen gleich sind.")
      : uiText(`Prüfe die Stelle mit «${tokens[pos]}» im Code. Die erlaubten Zeichen findest du unter «Was bedeuten die Zeichen?».`));
  if (result.type !== expected)
    throw Error(uiText("Deine Regel braucht einen Vergleich, damit sie Ja oder Nein ausgibt."));
  function run(inputs) {
    if (!steps.length) return {answer: result.calculate(inputs), values: []};
    const scope = Object.assign(Object.create(null), inputs);
    const values = steps.map(step => {
      const value = step.calculation.calculate(scope);
      scope[step.name] = value;
      return value;
    });
    return {answer: result.calculate(scope), values};
  }
  const declarations = steps.map(step => "const " + step.name + " = " + step.calculation.js + ";");
  return {type: result.type, steps, declarations, resultJS: result.js,
    js: [...declarations, result.js].join("\n"), run,
    calculate: inputs => steps.length ? run(inputs).answer : result.calculate(inputs)};
}
