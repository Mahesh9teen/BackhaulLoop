export const errMessage = (e: unknown): string => {
  if (e && typeof e === "object") {
    const o = e as { message?: string; code?: string };
    return o.message || o.code || "Something went wrong";
  }
  return typeof e === "string" ? e : "Something went wrong";
};
