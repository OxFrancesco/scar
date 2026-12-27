// Just enough of Blood's grammar to colour the example. What stands inside ${} gets the colour of a value, so the frame's number stands out.
export const blood = {
  name: "blood",
  scopeName: "source.blood",
  patterns: [{ include: "#code" }],
  repository: {
    code: { patterns: [
      { name: "string.quoted.triple.blood", begin: '"""', end: '"""', patterns: [{ include: "#value" }] },
      { name: "string.quoted.double.blood", begin: '"', end: '"', patterns: [{ include: "#value" }] },
      { name: "constant.numeric.blood", match: "\\b\\d+(\\.\\d+)?\\b" },
      { name: "keyword.control.blood", match: "\\b(let|while|for|in|is|if|else|mut|fn|pub|fail|needs|fails)\\b" },
    ] },
    value: { name: "constant.numeric.value.blood", begin: "\\$\\{", end: "\\}" },
  },
};
