import { expect, it } from "vitest";
import { csvText } from "@/lib/csv";

it("exports the supplied rows in order with quoted fields and CRLF records", () => {
  expect(csvText(["Zone", "kg"], [["Zone A", 12], ["Zone B", 0]])).toBe('"Zone","kg"\r\n"Zone A","12"\r\n"Zone B","0"');
});
it("preserves commas, quotes, multiline text and empty values", () => {
  expect(csvText(["Note"], [['a,"b"\nc'], [null]])).toBe('"Note"\r\n"a,""b""\nc"\r\n""');
});
it("neutralises spreadsheet formulas without changing numeric negatives", () => {
  expect(csvText(["Value"], [["=1+1"], [" @SUM(A1)"], ["\t-cmd"], [42], [-2]])).toBe('"Value"\r\n"\'=1+1"\r\n"\' @SUM(A1)"\r\n"\'\t-cmd"\r\n"42"\r\n"-2"');
});
