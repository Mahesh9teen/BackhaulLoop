import { csvText } from "@/lib/csv";

export function downloadFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null>>) {
  downloadFile(filename, csvText(headers, rows), "text/csv;charset=utf-8");
}