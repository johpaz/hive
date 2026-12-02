/**
 * xlsx-graficos - Gráficos nativos de Excel sobre un .xlsx ya generado por ExcelJS.
 *
 * ExcelJS no sabe escribir gráficos, así que se abre el zip con JSZip y se
 * inyecta el DrawingML necesario: `xl/charts/chartN.xml`, el ancla en el
 * `drawing` de la hoja (se reutiliza el de las imágenes si ya existe), las
 * relaciones y los content types. Los gráficos leen los datos de las celdas
 * de la propia hoja, así que siguen vivos al editar el archivo en Excel.
 */

import JSZip from "jszip";

export const TIPOS_GRAFICO = ["barras", "columnas", "lineas", "torta", "area", "dispersion"] as const;
export type TipoGrafico = (typeof TIPOS_GRAFICO)[number];

export const MAX_GRAFICOS_POR_HOJA = 10;

export interface GraficoNormalizado {
  tipo: TipoGrafico;
  titulo?: string;
  apilado: boolean;
  /** Rango de categorías (o de X en dispersión), ya con comillas de hoja: 'Hoja'!$A$2:$A$10 */
  categorias: string;
  series: Array<{ nombre?: string; refNombre?: string; valores: string }>;
  /** Columna y fila (base 0) de la esquina superior izquierda. */
  col: number;
  fila: number;
  anchoCm: number;
  altoCm: number;
}

export interface GraficosDeHoja {
  /** Id de la hoja en ExcelJS (`worksheet.id`): da el archivo xl/worksheets/sheet{id}.xml */
  hojaId: number;
  graficos: GraficoNormalizado[];
}

// ─── Normalización (pura) ───────────────────────────────────────────────────

const ALIAS_TIPO: Record<string, TipoGrafico> = {
  barras: "barras", barra: "barras", bar: "barras", horizontal: "barras",
  columnas: "columnas", columna: "columnas", column: "columnas", col: "columnas",
  lineas: "lineas", linea: "lineas", "líneas": "lineas", "línea": "lineas", line: "lineas",
  torta: "torta", pastel: "torta", pie: "torta", circular: "torta",
  area: "area", "área": "area",
  dispersion: "dispersion", "dispersión": "dispersion", scatter: "dispersion",
};

export function letraDeColumna(n: number): string {
  let s = "";
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

function indiceDeLetra(letras: string): number {
  let n = 0;
  for (const ch of letras.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

const CELDA = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,7})$/;
const RANGO = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,7})(?::\$?([A-Za-z]{1,3})\$?([0-9]{1,7}))?$/;

export const citarHoja = (nombre: string) => `'${nombre.replace(/'/g, "''")}'`;

/** Rango A1 (con o sin $) → referencia absoluta con hoja. */
function refAbsoluta(rango: string, hoja: string): string | null {
  const m = RANGO.exec(rango.trim());
  if (!m) return null;
  const [, c1, f1, c2, f2] = m;
  const a = `$${c1!.toUpperCase()}$${f1}`;
  if (!c2) return `${citarHoja(hoja)}!${a}`;
  return `${citarHoja(hoja)}!${a}:$${c2.toUpperCase()}$${f2}`;
}

export interface ContextoHoja {
  nombreHoja: string;
  encabezados: string[];
  /** Filas de datos (sin el encabezado). */
  nFilas: number;
  /** Columnas de la tabla, para la posición por defecto. */
  nCols: number;
}

/** Un nombre de encabezado → columna entera de datos; si no, un rango A1. */
function resolverRango(ref: unknown, ctx: ContextoHoja): { rango: string; encabezado?: string } | { error: string } {
  if (typeof ref !== "string" || !ref.trim()) return { error: "falta el rango o la columna" };
  const texto = ref.trim();
  const idx = ctx.encabezados.indexOf(texto);
  if (idx >= 0) {
    if (ctx.nFilas < 1) return { error: `la hoja no tiene filas de datos para «${texto}»` };
    const l = letraDeColumna(idx + 1);
    return { rango: `${citarHoja(ctx.nombreHoja)}!$${l}$2:$${l}$${ctx.nFilas + 1}`, encabezado: `${citarHoja(ctx.nombreHoja)}!$${l}$1` };
  }
  const abs = refAbsoluta(texto, ctx.nombreHoja);
  if (abs) return { rango: abs };
  return { error: `«${texto}» no es un encabezado de la hoja ni un rango tipo A2:A10` };
}

/** Valida y completa un gráfico pedido por el agente. */
export function normalizarGrafico(entrada: unknown, ctx: ContextoHoja, posicion: number): { ok: true; grafico: GraficoNormalizado } | { ok: false; error: string } {
  if (!entrada || typeof entrada !== "object") return { ok: false, error: "gráfico inválido" };
  const g = entrada as Record<string, unknown>;
  const tipo = ALIAS_TIPO[String(g.tipo ?? "columnas").trim().toLowerCase()];
  if (!tipo) return { ok: false, error: `tipo «${String(g.tipo)}» no soportado (usa: ${TIPOS_GRAFICO.join(", ")})` };

  const cat = resolverRango(g.categorias, ctx);
  if ("error" in cat) return { ok: false, error: `categorías: ${cat.error}` };

  const crudas = Array.isArray(g.series) ? g.series : g.valores !== undefined ? [{ valores: g.valores }] : [];
  if (crudas.length === 0) return { ok: false, error: "falta `series` (al menos una con `valores`)" };
  const series: GraficoNormalizado["series"] = [];
  for (const s of crudas.slice(0, 20)) {
    const so = (typeof s === "string" ? { valores: s } : s) as Record<string, unknown>;
    const val = resolverRango(so?.valores, ctx);
    if ("error" in val) return { ok: false, error: `serie: ${val.error}` };
    const nombre = typeof so.nombre === "string" && so.nombre.trim() ? so.nombre.trim().slice(0, 100) : undefined;
    series.push({ nombre, refNombre: nombre ? undefined : val.encabezado, valores: val.rango });
  }
  if (tipo === "torta") series.length = 1;

  let col = ctx.nCols + 1; // dos columnas a la derecha de la tabla (base 0)
  let fila = 0;
  const celda = typeof g.celda === "string" ? CELDA.exec(g.celda.trim()) : null;
  const altoCm = clamp(Number(g.alto), 3, 40, 9);
  const anchoCm = clamp(Number(g.ancho), 4, 50, 16);
  if (celda) { col = indiceDeLetra(celda[1]!) - 1; fila = Number(celda[2]) - 1; }
  else fila = posicion * (Math.ceil(altoCm / 0.5) + 2);

  return {
    ok: true,
    grafico: {
      tipo,
      titulo: typeof g.titulo === "string" && g.titulo.trim() ? g.titulo.trim().slice(0, 200) : undefined,
      apilado: g.apilado === true,
      categorias: cat.rango,
      series,
      col, fila, anchoCm, altoCm,
    },
  };
}

function clamp(v: number, min: number, max: number, def: number): number {
  return Number.isFinite(v) && v > 0 ? Math.min(max, Math.max(min, v)) : def;
}

// ─── XML ────────────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const PALETA = ["2563EB", "F59E0B", "10B981", "EF4444", "8B5CF6", "06B6D4", "EC4899", "84CC16", "F97316", "64748B"];
const color = (i: number) => PALETA[i % PALETA.length]!;

function tituloXml(texto: string, tamano = 1400): string {
  return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${tamano}" b="1"/></a:pPr><a:r><a:rPr lang="es-ES" sz="${tamano}" b="1"/><a:t>${esc(texto)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
}

function nombreSerieXml(s: GraficoNormalizado["series"][number]): string {
  if (s.nombre) return `<c:tx><c:v>${esc(s.nombre)}</c:v></c:tx>`;
  if (s.refNombre) return `<c:tx><c:strRef><c:f>${esc(s.refNombre)}</c:f></c:strRef></c:tx>`;
  return "";
}

function serieXml(g: GraficoNormalizado, s: GraficoNormalizado["series"][number], i: number): string {
  const base = `<c:idx val="${i}"/><c:order val="${i}"/>${nombreSerieXml(s)}`;
  const fill = `<a:solidFill><a:srgbClr val="${color(i)}"/></a:solidFill>`;
  const cat = `<c:cat><c:strRef><c:f>${esc(g.categorias)}</c:f></c:strRef></c:cat>`;
  const val = `<c:val><c:numRef><c:f>${esc(s.valores)}</c:f></c:numRef></c:val>`;
  switch (g.tipo) {
    case "barras":
    case "columnas":
      return `<c:ser>${base}<c:spPr>${fill}</c:spPr><c:invertIfNegative val="0"/>${cat}${val}</c:ser>`;
    case "lineas":
      return `<c:ser>${base}<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="${color(i)}"/></a:solidFill><a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${fill}</c:spPr></c:marker>${cat}${val}<c:smooth val="0"/></c:ser>`;
    case "area":
      return `<c:ser>${base}<c:spPr>${fill}</c:spPr>${cat}${val}</c:ser>`;
    case "torta":
      return `<c:ser>${base}<c:dLbls><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:showLeaderLines val="1"/></c:dLbls>${cat}${val}</c:ser>`;
    case "dispersion":
      return `<c:ser>${base}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr>${fill}</c:spPr></c:marker><c:xVal><c:numRef><c:f>${esc(g.categorias)}</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>${esc(s.valores)}</c:f></c:numRef></c:yVal><c:smooth val="0"/></c:ser>`;
  }
}

const AX_CAT = 111111111;
const AX_VAL = 222222222;

function ejesXml(g: GraficoNormalizado): string {
  const horizontal = g.tipo === "barras";
  const grid = `<c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>`;
  if (g.tipo === "dispersion") {
    return `<c:valAx><c:axId val="${AX_CAT}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${AX_VAL}"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
      + `<c:valAx><c:axId val="${AX_VAL}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>${grid}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${AX_CAT}"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`;
  }
  return `<c:catAx><c:axId val="${AX_CAT}"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${AX_VAL}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
    + `<c:valAx><c:axId val="${AX_VAL}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "b" : "l"}"/>${grid}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${AX_CAT}"/><c:crosses val="${horizontal ? "max" : "autoZero"}"/><c:crossBetween val="${g.tipo === "area" ? "midCat" : "between"}"/></c:valAx>`;
}

export function chartXml(g: GraficoNormalizado): string {
  const series = g.series.map((s, i) => serieXml(g, s, i)).join("");
  const ids = `<c:axId val="${AX_CAT}"/><c:axId val="${AX_VAL}"/>`;
  let grupo: string;
  switch (g.tipo) {
    case "barras":
    case "columnas":
      grupo = `<c:barChart><c:barDir val="${g.tipo === "barras" ? "bar" : "col"}"/><c:grouping val="${g.apilado ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${series}<c:gapWidth val="80"/>${g.apilado ? '<c:overlap val="100"/>' : ""}${ids}</c:barChart>`;
      break;
    case "lineas":
      grupo = `<c:lineChart><c:grouping val="${g.apilado ? "stacked" : "standard"}"/><c:varyColors val="0"/>${series}<c:marker val="1"/>${ids}</c:lineChart>`;
      break;
    case "area":
      grupo = `<c:areaChart><c:grouping val="${g.apilado ? "stacked" : "standard"}"/><c:varyColors val="0"/>${series}${ids}</c:areaChart>`;
      break;
    case "torta":
      grupo = `<c:pieChart><c:varyColors val="1"/>${series}<c:firstSliceAng val="0"/></c:pieChart>`;
      break;
    case "dispersion":
      grupo = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${series}${ids}</c:scatterChart>`;
      break;
  }
  const ejes = g.tipo === "torta" ? "" : ejesXml(g);
  const leyenda = g.series.length > 1 || g.tipo === "torta"
    ? `<c:legend><c:legendPos val="${g.tipo === "torta" ? "r" : "b"}"/><c:overlay val="0"/></c:legend>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`
    + `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<c:roundedCorners val="0"/><c:chart>${g.titulo ? tituloXml(g.titulo) : ""}<c:autoTitleDeleted val="${g.titulo ? 0 : 1}"/>`
    + `<c:plotArea><c:layout/>${grupo}${ejes}</c:plotArea>${leyenda}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>`
    + `<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr></c:chartSpace>`;
}

const EMU_CM = 360000;

function anclaXml(g: GraficoNormalizado, idDibujo: number, rId: string): string {
  return `<xdr:oneCellAnchor><xdr:from><xdr:col>${g.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${g.fila}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>`
    + `<xdr:ext cx="${Math.round(g.anchoCm * EMU_CM)}" cy="${Math.round(g.altoCm * EMU_CM)}"/>`
    + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${idDibujo}" name="Gráfico ${idDibujo}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>`
    + `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">`
    + `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${rId}"/>`
    + `</a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;
}

// ─── Inyección en el zip ────────────────────────────────────────────────────

const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const REL_DRAWING = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing";
const REL_CHART = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";
const CT_CHART = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
const CT_DRAWING = "application/vnd.openxmlformats-officedocument.drawing+xml";

const relsVacio = () => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${REL_NS}"></Relationships>`;

function siguienteRId(relsXml: string): string {
  let max = 0;
  for (const m of relsXml.matchAll(/Id="rId(\d+)"/g)) max = Math.max(max, Number(m[1]));
  return `rId${max + 1}`;
}

function anadirRel(relsXml: string, id: string, tipo: string, destino: string): string {
  return relsXml.replace("</Relationships>", `<Relationship Id="${id}" Type="${tipo}" Target="${destino}"/></Relationships>`);
}

function siguienteNumero(zip: JSZip, patron: RegExp): number {
  let max = 0;
  zip.forEach((ruta) => { const m = patron.exec(ruta); if (m) max = Math.max(max, Number(m[1])); });
  return max + 1;
}

/** Inyecta los gráficos en el .xlsx y devuelve el nuevo buffer. */
export async function inyectarGraficos(xlsx: Buffer, porHoja: GraficosDeHoja[]): Promise<Buffer> {
  const zip = await JSZip.loadAsync(xlsx);
  const tipos: string[] = [];

  for (const { hojaId, graficos } of porHoja) {
    if (graficos.length === 0) continue;
    const rutaHoja = `xl/worksheets/sheet${hojaId}.xml`;
    const rutaRelsHoja = `xl/worksheets/_rels/sheet${hojaId}.xml.rels`;
    const hojaXml = await zip.file(rutaHoja)?.async("string");
    if (!hojaXml) throw new Error(`No se encontró ${rutaHoja} para insertar gráficos`);

    // ¿La hoja ya tiene un drawing (por imágenes)? Si sí, se amplía.
    let relsHoja = (await zip.file(rutaRelsHoja)?.async("string")) ?? relsVacio();
    const relDrawing = new RegExp(`<Relationship [^>]*Type="${REL_DRAWING}"[^>]*>`).exec(relsHoja)?.[0];
    let rutaDrawing: string;
    let drawingXml: string;
    let relsDrawing: string;
    let hojaNueva = hojaXml;

    if (relDrawing) {
      const destino = /Target="([^"]+)"/.exec(relDrawing)![1]!;
      rutaDrawing = destino.startsWith("/") ? destino.slice(1) : `xl/${destino.replace(/^\.\.\//, "")}`;
      drawingXml = (await zip.file(rutaDrawing)!.async("string"));
      const rutaRelsDrawing = rutaDrawing.replace("drawings/", "drawings/_rels/") + ".rels";
      relsDrawing = (await zip.file(rutaRelsDrawing)?.async("string")) ?? relsVacio();
    } else {
      const n = siguienteNumero(zip, /^xl\/drawings\/drawing(\d+)\.xml$/);
      rutaDrawing = `xl/drawings/drawing${n}.xml`;
      drawingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"></xdr:wsDr>`;
      relsDrawing = relsVacio();
      tipos.push(`<Override PartName="/${rutaDrawing}" ContentType="${CT_DRAWING}"/>`);
      const rId = siguienteRId(relsHoja);
      relsHoja = anadirRel(relsHoja, rId, REL_DRAWING, `../drawings/drawing${n}.xml`);
      const etiqueta = `<drawing r:id="${rId}"/>`;
      // `drawing` va antes de legacyDrawing / tableParts / extLst y después de pageSetup.
      const corte = /<(legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)[\s>/]/.exec(hojaNueva);
      hojaNueva = corte ? hojaNueva.slice(0, corte.index) + etiqueta + hojaNueva.slice(corte.index) : hojaNueva.replace("</worksheet>", `${etiqueta}</worksheet>`);
      if (!/xmlns:r=/.test(hojaNueva)) hojaNueva = hojaNueva.replace("<worksheet ", `<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" `);
    }

    let idDibujo = 1000;
    for (const m of drawingXml.matchAll(/<xdr:cNvPr id="(\d+)"/g)) idDibujo = Math.max(idDibujo, Number(m[1]));

    let anclas = "";
    for (const g of graficos) {
      const nChart = siguienteNumero(zip, /^xl\/charts\/chart(\d+)\.xml$/);
      zip.file(`xl/charts/chart${nChart}.xml`, chartXml(g));
      tipos.push(`<Override PartName="/xl/charts/chart${nChart}.xml" ContentType="${CT_CHART}"/>`);
      const rId = siguienteRId(relsDrawing);
      relsDrawing = anadirRel(relsDrawing, rId, REL_CHART, `../charts/chart${nChart}.xml`);
      anclas += anclaXml(g, ++idDibujo, rId);
    }

    drawingXml = drawingXml.replace("</xdr:wsDr>", `${anclas}</xdr:wsDr>`);
    zip.file(rutaDrawing, drawingXml);
    zip.file(rutaDrawing.replace("drawings/", "drawings/_rels/") + ".rels", relsDrawing);
    zip.file(rutaRelsHoja, relsHoja);
    if (hojaNueva !== hojaXml) zip.file(rutaHoja, hojaNueva);
  }

  if (tipos.length) {
    const ct = await zip.file("[Content_Types].xml")!.async("string");
    zip.file("[Content_Types].xml", ct.replace("</Types>", `${tipos.join("")}</Types>`));
  }
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}
