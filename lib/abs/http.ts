import { ConnectorError, TOOLS } from "./abs-contract.mjs";

/** Query arguments stay strings except where the published tool schema requires another type. */
export function queryArguments(operation: string, search: URLSearchParams) {
  const tool = TOOLS.find((t) => t.name === operation);
  if (!tool) throw new ConnectorError("unknown_tool", "Unknown ABS operation.");
  const rules: Record<string, { type: string }> = tool.inputSchema.properties;
  const args: Record<string, string | number | boolean> = Object.create(null);
  for (const [key, raw] of search) {
    if (!Object.hasOwn(rules, key) || Object.hasOwn(args, key))
      throw new ConnectorError(
        "invalid_input",
        "Unknown or repeated argument.",
      );
    switch (rules[key].type) {
      case "integer":
        if (!/^\d+$/.test(raw))
          throw new ConnectorError(
            "invalid_input",
            key + " must be a whole number.",
          );
        args[key] = Number(raw);
        break;
      case "boolean":
        if (raw !== "true" && raw !== "false")
          throw new ConnectorError(
            "invalid_input",
            key + " must be true or false.",
          );
        args[key] = raw === "true";
        break;
      default:
        args[key] = raw;
    }
  }
  return args;
}

export function absErrorResponse(err: unknown) {
  if (!(err instanceof ConnectorError))
    return Response.json(
      { message: "The ABS request could not be completed." },
      { status: 502 },
    );
  const code: string = err.code;
  const status =
    code === "invalid_input"
      ? 400
      : ["unknown_tool", "outside_snapshot", "abs_http_404"].includes(code)
        ? 404
        : code === "abs_http_429"
          ? 429
          : code === "abs_timeout"
            ? 504
            : 502;
  return Response.json(
    { message: err.message, code, ...err.info },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
