export const askUserTool = {
  name: "ask_user",
  label: "Ask user",
  description: "Pause this step for one consequential decision that only the user can make. Ask in the user's language, give two or three distinct choices, and optionally mark one recommendation. The user can also type their own answer. Use ordinary judgment for minor, reversible choices. Never ask for passwords, access tokens or payment details. The answer does not grant tool permissions.",
  contextTool: true,
  parallelizable: false,
  parameters: {
    type: "object",
    properties: {
      question: { type: "string", minLength: 1, maxLength: 240 },
      options: {
        type: "array", minItems: 2, maxItems: 3,
        items: {
          type: "object",
          properties: {
            label: { type: "string", minLength: 1, maxLength: 80 },
            description: { type: "string", maxLength: 150 },
          },
          required: ["label"], additionalProperties: false,
        },
      },
      recommendedIndex: { type: "integer", minimum: 0, maximum: 2, description: "Zero-based index of the recommended option." },
    },
    required: ["question", "options"], additionalProperties: false,
  },
};

export const maxQuestionAnswer = 800;

export function normalizeUserQuestion(args) {
  const question = args.question.trim();
  const options = args.options.map(option => ({
    label: option.label.trim(),
    description: option.description?.trim() || "",
  }));
  const distinct = new Set(options.map(option => option.label.toLowerCase()));
  if (!question || options.some(option => !option.label) || distinct.size !== options.length ||
      (args.recommendedIndex !== undefined && args.recommendedIndex >= options.length)) {
    throw new Error("Provide a question, distinct option labels and a valid recommendation index.");
  }
  return { question, options, recommendedIndex: args.recommendedIndex };
}

export function resolveQuestionAnswer(question, input) {
  if (Number.isInteger(input.optionIndex) && input.text === undefined && question.options[input.optionIndex]) {
    return { optionIndex: input.optionIndex, answer: question.options[input.optionIndex].label };
  }
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (input.optionIndex === undefined && text && Array.from(text).length <= maxQuestionAnswer) return { answer: text };
  throw new Error("Choose one listed option or enter an answer of up to " + maxQuestionAnswer + " characters.");
}
