import Ajv2020 from "ajv/dist/2020.js";
import Ajv2019 from "ajv/dist/2019.js";
import Ajv from "ajv";

const validators = new WeakMap();

function validatorFor(schema) {
  if (typeof schema !== "object" || schema === null) return new Ajv({ strict: false, validateFormats: false }).compile(schema);
  let validate = validators.get(schema);
  if (!validate) {
    // No coercion, default injection, remote schema fetches or argument mutation.
    const Engine = schema.$schema?.includes("2020-12") ? Ajv2020 : schema.$schema?.includes("2019-09") ? Ajv2019 : Ajv;
    const ajv = new Engine({ strict: false, allErrors: true, validateFormats: false });
    validate = ajv.compile(schema);
    ajv.removeSchema(schema);
    validators.set(schema, validate);
  }
  return validate;
}

export function validateToolArguments(tool, args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return { ok: false, code: "PRISM_TOOL_ARGUMENTS", issues: ["arguments must be a JSON object"] };
  }
  try {
    const validate = validatorFor(tool.parameters ?? { type: "object" });
    if (validate(args)) return { ok: true };
    return {
      ok: false,
      code: "PRISM_TOOL_ARGUMENTS",
      issues: (validate.errors || []).slice(0, 6).map(error => {
        const path = error.instancePath || "/";
        const field = error.params.missingProperty || error.params.additionalProperty;
        const allowed = error.keyword === "enum" ? " " + JSON.stringify(error.params.allowedValues) : "";
        return path + (field ? " " + field : "") + " " + error.message + allowed;
      }),
    };
  } catch {
    return { ok: false, code: "PRISM_TOOL_SCHEMA", issues: ["The tool's input schema cannot be validated. Choose another permitted tool or report this tool configuration error."] };
  }
}

export function assertToolArguments(tool, args) {
  const result = validateToolArguments(tool, args);
  if (result.ok) return;
  const error = new Error("Invalid arguments for " + tool.name + ": " + result.issues.join("; "));
  error.code = result.code;
  error.issues = result.issues;
  throw error;
}

export function parseToolArguments(text) {
  try { return JSON.parse(text); }
  catch {
    const error = new Error("Tool arguments must be valid JSON. Escape quotes/newlines and pass an object, not prose.");
    error.code = "PRISM_TOOL_ARGUMENTS";
    error.issues = ["arguments are not valid JSON"];
    throw error;
  }
}

// Preserve representations that these Prism tools already accepted before schema validation.
export function normalizeToolArguments(tool, args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return args;
  if (tool.name === "create_project_files" && typeof args.files === "string") {
    let files;
    try { files = JSON.parse(args.files); } catch { /* Report the array shape below. */ }
    if (!Array.isArray(files)) {
      const error = new Error("Pass files as a JSON array of objects with name and content, not a malformed JSON string.");
      error.code = "PRISM_TOOL_ARGUMENTS";
      error.issues = ["/files must be an array of objects"];
      throw error;
    }
    return { ...args, files };
  }
  if (tool.name === "create_chart_report" && args.report && typeof args.report === "object" && !Array.isArray(args.report)) {
    return { ...args, report: JSON.stringify(args.report) };
  }
  return args;
}
