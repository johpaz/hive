import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "../packages/core/node_modules/jszip";
import ExcelJS from "../packages/core/node_modules/exceljs";
import { officeEscribirXlsxTool } from "../packages/core/src/tools/office/office-escribir-xlsx";
import { officeEditarXlsxTool } from "../packages/core/src/tools/office/office-editar-xlsx";
import { normalizarGrafico } from "../packages/core/src/tools/office/xlsx-graficos";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEklEQVR4nGP8z8DwnwEIGBkYAB4KAgMEF1YdAAAAAElFTkSuQmCC", "base64");
let ws: string;
const cfg = () => ({ configurable: { workspace: ws } });
const zipDe = async (f: string) => JSZip.loadAsync(readFileSync(join(ws, f)));
const datos = [
  { Mes: "Ene", Ventas: 10, Costos: 4 },
  { Mes: "Feb", Ventas: 14, Costos: 6 },
  { Mes: "Mar", Ventas: 9, Costos: 5 },
];

beforeAll(() => { ws = mkdtempSync(join(tmpdir(), "xlsx-graf-")); writeFileSync(join(ws, "foto.png"), PNG); });

describe("gráficos nativos en xlsx", () => {
  test("un gráfico de cada tipo queda en el zip y el libro reabre", async () => {
    const tipos = ["columnas", "barras", "lineas", "torta", "area", "dispersion"];
    const graficos = tipos.map((tipo) => ({
      tipo, titulo: `G ${tipo}`, categorias: tipo === "dispersion" ? "Ventas" : "Mes",
      series: tipo === "torta" ? [{ valores: "Ventas" }] : [{ valores: "Ventas" }, { valores: "Costos", nombre: "Costos & más" }],
    }));
    const r: any = await officeEscribirXlsxTool.execute({ ruta: "g.xlsx", hojas: [{ nombre: "Datos", datos, graficos }] }, cfg());
    expect(r.ok).toBe(true); expect(r.graficos).toBe(6); expect(r.aviso).toBeUndefined();
    const z = await zipDe("g.xlsx");
    for (let n = 1; n <= 6; n++) expect(z.file(`xl/charts/chart${n}.xml`)).not.toBeNull();
    const chart1 = await z.file("xl/charts/chart1.xml")!.async("string");
    expect(chart1).toContain("<c:f>'Datos'!$A$2:$A$4</c:f>");
    expect(chart1).toContain("<c:f>'Datos'!$B$2:$B$4</c:f>");
    expect(await z.file("xl/charts/chart2.xml")!.async("string")).toContain('<c:barDir val="bar"/>');
    expect(await z.file("xl/charts/chart6.xml")!.async("string")).toContain("<c:scatterChart>");
    expect(await z.file("xl/charts/chart1.xml")!.async("string")).toContain("Costos &amp; más");
    const ct = await z.file("[Content_Types].xml")!.async("string");
    expect(ct.match(/drawingml\.chart\+xml/g)?.length).toBe(6);
    expect((await z.file("xl/worksheets/sheet1.xml")!.async("string"))).toContain("<drawing r:id=");
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(join(ws, "g.xlsx"));
    expect(wb.getWorksheet("Datos")!.rowCount).toBe(4);
  });

  test("hoja con imagen y gráfico comparten drawing", async () => {
    const r: any = await officeEscribirXlsxTool.execute({ ruta: "m.xlsx", hojas: [
      { nombre: "Otra", datos: [{ a: 1 }] },
      { nombre: "D'atos", datos, imagenes: [{ ruta: "foto.png", celda: "H20" }], graficos: [{ tipo: "pastel", categorias: "Mes", series: [{ valores: "B2:B4" }] }] },
    ] }, cfg());
    expect(r.ok).toBe(true); expect(r.imagenes).toBe(1); expect(r.graficos).toBe(1);
    const z = await zipDe("m.xlsx");
    const drawings = Object.keys(z.files).filter((n) => /^xl\/drawings\/drawing\d+\.xml$/.test(n));
    expect(drawings.length).toBe(1);
    const d = await z.file(drawings[0]!)!.async("string");
    expect(d).toContain("<xdr:pic>"); expect(d).toContain("<xdr:graphicFrame");
    expect(await z.file("xl/charts/chart1.xml")!.async("string")).toContain("'D''atos'!$A$2:$A$4");
  });

  test("rango inválido: aviso y el resto del archivo sale bien", async () => {
    const r: any = await officeEscribirXlsxTool.execute({ ruta: "x.xlsx", hojas: [{ nombre: "D", datos, graficos: [
      { tipo: "radar", categorias: "Mes", series: [{ valores: "Ventas" }] },
      { tipo: "columnas", categorias: "Nada", series: [{ valores: "Ventas" }] },
      { tipo: "columnas", categorias: "Mes", series: [{ valores: "Ventas" }] },
    ] }] }, cfg());
    expect(r.ok).toBe(true); expect(r.graficos).toBe(1);
    expect(r.aviso).toContain("radar"); expect(r.aviso).toContain("Nada");
  });

  test("normalizar: posición por defecto y límites", () => {
    const ctx = { nombreHoja: "H", encabezados: ["a", "b"], nFilas: 5, nCols: 2 };
    const r = normalizarGrafico({ tipo: "linea", categorias: "a", series: ["b"], alto: 9 }, ctx, 1);
    expect(r.ok && r.grafico.tipo).toBe("lineas");
    expect(r.ok && r.grafico.col).toBe(3);
    expect(r.ok && r.grafico.fila).toBeGreaterThan(0);
  });

  test("editar un libro con gráficos avisa de que se pierden", async () => {
    const r: any = await officeEditarXlsxTool.execute({ ruta: join(ws, "g.xlsx"), cambios: [{ hoja: "Datos", celda: "B2", valor: 99 }] }, cfg());
    expect(r.ok).toBe(true); expect(r.aviso).toContain("gráficos");
  });
});
