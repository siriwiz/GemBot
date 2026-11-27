export const builtinTools = [
  { name: "calculate", description: "Evaluate an arithmetic operation on two numbers", parameters: { type: "object", properties: { operation: { type: "string", enum: ["add", "subtract", "multiply", "divide", "power", "modulo"] }, a: { type: "number" }, b: { type: "number" } }, required: ["operation", "a", "b"], additionalProperties: false } },
  { name: "current_time", description: "Get the current date and time in an IANA timezone", parameters: { type: "object", properties: { timezone: { type: "string", description: "Example: Asia/Bangkok or UTC" } }, required: ["timezone"], additionalProperties: false } },
];

