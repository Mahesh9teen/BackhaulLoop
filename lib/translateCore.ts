export const SUPPORTED_LANGS = {
  en: "English",
  es: "Español",
  vi: "Tiếng Việt",
  fr: "Français",
  pt: "Português",
  de: "Deutsch",
} as const;

export type LangCode = keyof typeof SUPPORTED_LANGS;

export const isLangCode = (v: unknown): v is LangCode =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(SUPPORTED_LANGS, v);

/** Offline phrasebook for the demo's handling notes, used when Amazon Translate is unavailable or throttled. */
const PHRASEBOOK: Record<Exclude<LangCode, "en">, Record<string, string>> = {
  es: {
    "keep chilled at 4°c": "Mantener refrigerado a 4 °C",
    "keep upright": "Mantener en posición vertical",
    "upright crates only": "Solo cajas en posición vertical",
    "do not stack": "No apilar",
    "fresh bread": "Pan fresco",
    "nut-free": "sin frutos secos",
    "contains milk": "Contiene leche",
    "handle gently": "Manejar con cuidado",
    "fragile wedding bouquets": "Ramos de boda frágiles",
    "keep upright and cool": "Mantener vertical y fresco",
    "sealed bags": "Bolsas selladas",
    "store dry": "Almacenar en seco",
    "strong smell": "Olor fuerte",
    "sealed bins only": "Solo contenedores sellados",
  },
  vi: {
    "keep chilled at 4°c": "Giữ lạnh ở 4°C",
    "keep upright": "Giữ thẳng đứng",
    "upright crates only": "Chỉ dùng thùng đặt thẳng đứng",
    "do not stack": "Không xếp chồng",
    "fresh bread": "Bánh mì tươi",
    "nut-free": "không chứa hạt",
    "contains milk": "Có chứa sữa",
    "handle gently": "Xử lý nhẹ nhàng",
    "fragile wedding bouquets": "Hoa cưới dễ vỡ",
    "keep upright and cool": "Giữ thẳng đứng và mát",
    "sealed bags": "Túi niêm phong",
    "store dry": "Bảo quản khô ráo",
    "strong smell": "Mùi nồng",
    "sealed bins only": "Chỉ dùng thùng kín",
  },
  fr: {
    "keep chilled at 4°c": "Conserver au frais à 4 °C",
    "keep upright": "Garder à la verticale",
    "upright crates only": "Caisses à la verticale uniquement",
    "do not stack": "Ne pas empiler",
    "fresh bread": "Pain frais",
    "nut-free": "sans fruits à coque",
    "contains milk": "Contient du lait",
    "handle gently": "Manipuler avec précaution",
    "fragile wedding bouquets": "Bouquets de mariage fragiles",
    "keep upright and cool": "Garder droit et au frais",
    "sealed bags": "Sacs scellés",
    "store dry": "Conserver au sec",
    "strong smell": "Forte odeur",
    "sealed bins only": "Bacs scellés uniquement",
  },
  pt: {
    "keep chilled at 4°c": "Manter refrigerado a 4 °C",
    "keep upright": "Manter na vertical",
    "upright crates only": "Apenas caixas na vertical",
    "do not stack": "Não empilhar",
    "fresh bread": "Pão fresco",
    "nut-free": "sem frutos secos",
    "contains milk": "Contém leite",
    "handle gently": "Manusear com cuidado",
    "fragile wedding bouquets": "Buquês de casamento frágeis",
    "keep upright and cool": "Manter na vertical e fresco",
    "sealed bags": "Sacos selados",
    "store dry": "Armazenar seco",
    "strong smell": "Cheiro forte",
    "sealed bins only": "Apenas recipientes selados",
  },
  de: {
    "keep chilled at 4°c": "Bei 4 °C gekühlt halten",
    "keep upright": "Aufrecht halten",
    "upright crates only": "Nur aufrechte Kisten",
    "do not stack": "Nicht stapeln",
    "fresh bread": "Frisches Brot",
    "nut-free": "nussfrei",
    "contains milk": "Enthält Milch",
    "handle gently": "Vorsichtig behandeln",
    "fragile wedding bouquets": "Zerbrechliche Hochzeitssträuße",
    "keep upright and cool": "Aufrecht und kühl halten",
    "sealed bags": "Versiegelte Beutel",
    "store dry": "Trocken lagern",
    "strong smell": "Starker Geruch",
    "sealed bins only": "Nur verschlossene Behälter",
  },
};

/** Phrase-by-phrase offline translation. Unknown text is returned unchanged, never fabricated. */
export function fallbackTranslate(text: string, target: LangCode): string {
  if (target === "en") return text;
  const book = PHRASEBOOK[target];
  let out = text;
  for (const phrase of Object.keys(book).sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), book[phrase]);
  }
  return out;
}
