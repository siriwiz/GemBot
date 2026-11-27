export function normalizeDisplayMath(markdown) {
  if (typeof markdown !== "string") return markdown;
  const lines = markdown.split(/\r?\n/u);
  const codeFence = /^ {0,3}([~\x60]{3,})/u;
  const dollarFence = /^ {0,3}\$\$[\t ]*$/u;
  function findClosing(start, closing) {
    for (let next = start + 1; next < lines.length; next++) {
      if (codeFence.test(lines[next])) break;
      if (closing.test(lines[next])) return next;
    }
    return -1;
  }
  const output = [];
  let fence;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const marker = codeFence.exec(line)?.[1];
    if (fence) {
      output.push(line);
      if (marker?.[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = undefined;
      continue;
    }
    if (marker) {
      fence = marker;
      output.push(line);
      continue;
    }
    if (dollarFence.test(line)) {
      const end = findClosing(index, dollarFence);
      if (end !== -1) {
        output.push("", ...lines.slice(index, end + 1), "");
        index = end;
        continue;
      }
    }
    const inline = /^ {0,3}(?:\\\[(.*?)\\\]|\$\$(?!\$)(.+?)\$\$)[\t ]*$/u.exec(line);
    if (inline && (inline[1] || inline[2]).trim()) {
      output.push("", "$$", (inline[1] || inline[2]).trim(), "$$", "");
    } else if (/^ {0,3}\\\[[\t ]*$/u.test(line)) {
      const end = findClosing(index, /^ {0,3}\\\][\t ]*$/u);
      if (end !== -1) {
        output.push("", "$$", ...lines.slice(index + 1, end), "$$", "");
        index = end;
      } else output.push(line);
    } else output.push(line);
  }
  return output.join("\n");
}

function tokenizeCurrency(effects, ok, nok) {
  return effects.check({ tokenize: amount }, dollar, nok);

  function dollar(code) {
    effects.enter("literalMathDollar");
    effects.consume(code);
    effects.exit("literalMathDollar");
    return ok;
  }

  function amount(look, yes, no) {
    let hasDigit = false;
    let spaced = false;
    return start;
    function start(code) {
      look.enter("currencyLookahead");
      look.consume(code);
      return digits;
    }
    function digits(code) {
      if (code >= 48 && code <= 57) {
        hasDigit = true;
        look.consume(code);
        return digits;
      }
      if (!hasDigit) return no(code);
      if (code === 44 || code === 46) {
        look.consume(code);
        return digits;
      }
      return code === 32 || code === -2 ? spaces(code) : end(code);
    }
    function spaces(code) {
      if (code === 32 || code === -2) {
        spaced = true;
        look.consume(code);
        return spaces;
      }
      return end(code);
    }
    function end(code) {
      if (code !== null && code > 0 && "$=+-*/^_<>\\(){}[]".includes(String.fromCharCode(code))) return no(code);
      if (!spaced && code !== null && /[\p{L}\p{N}]/u.test(String.fromCodePoint(Math.max(0, code)))) return no(code);
      look.exit("currencyLookahead");
      return yes(code);
    }
  }
}

function tokenizeBackslashMath(effects, ok, nok) {
  let closing;
  let display;
  let lineOpen = false;

  return start;

  function start(code) {
    effects.enter("backslashMath");
    openLine();
    effects.consume(code);
    return opening;
  }

  function opening(code) {
    if (code !== 40 && code !== 91) return nok(code);
    display = code === 91;
    closing = display ? 93 : 41;
    effects.consume(code);
    return body;
  }

  function body(code) {
    if (code === null || (!display && code < -2)) return nok(code);
    if (code < -2) {
      closeLine();
      effects.enter("backslashMathLineEnding");
      effects.consume(code);
      effects.exit("backslashMathLineEnding");
      return body;
    }
    if (!lineOpen) openLine();
    effects.consume(code);
    return code === 92 ? escape : body;
  }

  function escape(code) {
    if (code === closing) {
      effects.consume(code);
      closeLine();
      effects.exit("backslashMath");
      return ok;
    }
    if (code === 92) {
      effects.consume(code);
      return body;
    }
    return body(code);
  }

  function openLine() {
    effects.enter("backslashMathLine");
    lineOpen = true;
  }

  function closeLine() {
    if (!lineOpen) return;
    effects.exit("backslashMathLine");
    lineOpen = false;
  }
}

export default function remarkBackslashMath() {
  const data = this.data();
  (data.micromarkExtensions ||= []).push({
    text: { 36: { name: "literalMathDollar", tokenize: tokenizeCurrency }, 92: { name: "backslashMath", tokenize: tokenizeBackslashMath } },
  });
  (data.fromMarkdownExtensions ||= []).push({
    enter: {
      backslashMath(token) {
        this.enter({ type: "inlineMath", value: "" }, token);
      },
    },
    exit: {
      literalMathDollar(token) { this.config.enter.data.call(this, token); this.config.exit.data.call(this, token); },
      backslashMath(token) {
        const source = this.sliceSerialize(token);
        const value = source.slice(2, -2).trim();
        const node = this.stack.at(-1);
        node.value = value;
        node.data = {
          hName: "code",
          hProperties: { className: ["language-math", source[1] === "[" ? "math-display" : "math-inline"] },
          hChildren: [{ type: "text", value }],
        };
        this.exit(token);
      },
    },
  });

  return (tree, file) => {
    const source = String(file);
    function visit(node) {
      const onlyChild = node.type === "paragraph" && node.children.length === 1 ? node.children[0] : null;
      if (onlyChild?.type === "inlineMath" && source.startsWith("$$", onlyChild.position.start.offset)) {
        onlyChild.data.hProperties.className = ["language-math", "math-display"];
      }

      for (const child of node.children || []) visit(child);
    }
    visit(tree);
  };
}
