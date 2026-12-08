// Reads an uploaded CSV or Excel file in the browser into a matrix of cells (nothing is uploaded here).
// The two parsers are loaded only when a file is chosen, so they stay out of the main bundle.
// Excel is read with read-excel-file's single-thread build: no web worker is needed, so the site's strict
// Content-Security-Policy (client/vercel.json) does not have to allow workers.
import { checkFileBasics } from "./employeeImport.js";

const isExcel = (name) => /\.xlsx$/i.test(name);

const readCsvText = async (text) => {
  const { default: Papa } = await import("papaparse");
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // drop the byte order mark Excel adds
  const out = Papa.parse(clean, { skipEmptyLines: "greedy" }); // delimiter (comma, semicolon, tab) is detected
  // Quote problems or ragged lines are tolerated; only a file with no rows at all is a failure
  if (out.data.length === 0) return [];
  return out.data;
};

// Returns { sheets: [{ name, matrix }] }. CSV has one sheet. Throws Error with a message fit to show to the user.
export const readImportFile = async (file) => {
  const problem = checkFileBasics(file);
  if (problem) throw new Error(problem);

  try {
    if (isExcel(file.name)) {
      const { default: readExcelFile } = await import("read-excel-file/universal-single-thread");
      const sheets = await readExcelFile(file);
      return { sheets: sheets.map((s) => ({ name: s.sheet, matrix: s.data })) };
    }
    return { sheets: [{ name: file.name, matrix: await readCsvText(await file.text()) }] };
  } catch (error) {
    console.error("Could not read the import file:", error);
    throw new Error(isExcel(file.name) ? "That file could not be read. Is it a real .xlsx workbook (not password protected)? You can also save it as CSV." : "That file could not be read as CSV.", { cause: error });
  }
};
