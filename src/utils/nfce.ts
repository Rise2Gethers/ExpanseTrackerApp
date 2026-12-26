// Leitura de NFC-e (nota fiscal do consumidor) a partir do QR code.
//
// O QR traz um link para a consulta pública da Sefaz com a chave de acesso
// de 44 dígitos. A chave já informa estado, CNPJ da loja, mês e número da
// nota. Valor, itens e forma de pagamento só aparecem na página da Sefaz,
// que o app abre num navegador interno e entrega para `parseNfcePage`.
//
// Por enquanto só o Rio de Janeiro (código de UF 33) é aceito.

export const supportedUf = "33";

export type NfceQr = {
  url: string;
  accessKey: string;
  uf: string;
  cnpj: string;
  month: string; // AAAA-MM de emissão
  number: number;
};

export type PaymentKind = "credit" | "debit" | "pix" | "cash" | "other";

export type NfceItem = {
  name: string;
  quantity: number;
  unit: string;
  cents: number;
};

export type NfceReceipt = {
  store: string;
  cnpj: string;
  cents: number;
  issuedAt: string | null; // AAAA-MM-DD
  payment: PaymentKind;
  paymentLabel: string;
  items: NfceItem[];
};

export class NfceError extends Error {}

function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

// Dígito verificador da chave de acesso (módulo 11, pesos 2 a 9).
export function validAccessKey(key: string) {
  if (!/^\d{44}$/.test(key)) return false;
  let sum = 0;
  let weight = 2;
  for (let index = 42; index >= 0; index--) {
    sum += Number(key[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  const digit = rest < 2 ? 0 : 11 - rest;
  return digit === Number(key[43]);
}

export function parseNfceQr(text: string): NfceQr {
  const value = text.trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new NfceError("Este QR code não é de uma nota fiscal.");
  }
  if (!/^https?:$/.test(url.protocol)) {
    throw new NfceError("Este QR code não é de uma nota fiscal.");
  }
  const parameter =
    url.searchParams.get("p") ?? url.searchParams.get("chNFe") ?? "";
  const accessKey = onlyDigits(parameter.split("|")[0] ?? "");
  if (!validAccessKey(accessKey)) {
    throw new NfceError("Este QR code não é de uma nota fiscal.");
  }
  const uf = accessKey.slice(0, 2);
  if (uf !== supportedUf) {
    throw new NfceError(
      "Por enquanto o app só lê notas fiscais emitidas no Rio de Janeiro.",
    );
  }
  if (accessKey.slice(20, 22) !== "65") {
    throw new NfceError("Este QR code não é de uma nota fiscal de consumidor.");
  }
  // O link precisa ser da própria Sefaz-RJ: o app só abre esse site.
  if (!/(^|\.)fazenda\.rj\.gov\.br$/i.test(url.hostname)) {
    throw new NfceError(
      "O link deste QR code não é da Sefaz do Rio de Janeiro.",
    );
  }
  return {
    url: url.toString(),
    accessKey,
    uf,
    cnpj: accessKey.slice(6, 20),
    month: `20${accessKey.slice(2, 4)}-${accessKey.slice(4, 6)}`,
    number: Number(accessKey.slice(25, 34)),
  };
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

// Letras acentuadas em entidades HTML (&Eacute;, &ccedil;, &atilde;...).
const accents: Record<string, string> = {
  acute: "́",
  grave: "̀",
  circ: "̂",
  tilde: "̃",
  uml: "̈",
  cedil: "̧",
};
for (const letter of "AEIOUCNaeioucn") {
  for (const [name, mark] of Object.entries(accents)) {
    const char = (letter + mark).normalize("NFC");
    if (char.length === 1) entities[letter + name] = char;
  }
}
entities.ordm = "º";
entities.ordf = "ª";

function decode(text: string) {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const number =
        code[1].toLowerCase() === "x"
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      return Number.isFinite(number) ? String.fromCodePoint(number) : match;
    }
    return entities[code] ?? entities[code.toLowerCase()] ?? match;
  });
}

function clean(html: string) {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

// "1.234,56" → 123456 centavos.
function readCents(text: string) {
  const match = /(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})/.exec(text);
  if (!match) return null;
  return Number(match[1].replace(/\./g, "")) * 100 + Number(match[2]);
}

function readNumber(text: string) {
  const match = /\d+(?:[.,]\d+)?/.exec(text);
  return match ? Number(match[0].replace(",", ".")) : 0;
}

// Conteúdo do primeiro elemento cuja classe ou id contém `name`.
function byMarker(html: string, name: string) {
  const pattern = new RegExp(
    `<([a-z0-9]+)[^>]*(?:class|id)="[^"]*\\b${name}\\b[^"]*"[^>]*>([\\s\\S]*?)</\\1>`,
    "i",
  );
  const match = pattern.exec(html);
  return match ? clean(match[2]) : "";
}

export function paymentKind(label: string): PaymentKind {
  const text = label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (/credito/.test(text)) return "credit";
  if (/debito/.test(text)) return "debit";
  if (/\bpix\b|pagamento instantaneo/.test(text)) return "pix";
  if (/dinheiro/.test(text)) return "cash";
  return "other";
}

const paymentNames = [
  "Cartão de Crédito",
  "Cartão de Débito",
  "Cartao de Credito",
  "Cartao de Debito",
  "Pagamento Instantâneo (PIX)",
  "PIX",
  "Dinheiro",
  "Vale Alimentação",
  "Vale Refeição",
];

function readItems(html: string): NfceItem[] {
  const table = /<table[^>]*id="tabResult"[^>]*>([\s\S]*?)<\/table>/i.exec(
    html,
  );
  if (!table) return [];
  const items: NfceItem[] = [];
  for (const row of table[1].split(/<tr\b/i).slice(1)) {
    const name = byMarker(row, "txtTit");
    const total = byMarker(row, "valor");
    const cents = readCents(total);
    if (!name || cents === null) continue;
    items.push({
      name,
      quantity: readNumber(byMarker(row, "Rqtd").replace(/qtde\.?:?/i, "")),
      unit: byMarker(row, "RUN")
        .replace(/^UN:?\s*/i, "")
        .trim(),
      cents,
    });
  }
  return items;
}

// Lê a página de consulta da NFC-e no layout padrão do Portal da NFC-e, que
// a Sefaz-RJ usa. Quando o layout não bate, usa o texto da página como
// reserva. Devolve null se não encontrar nem o valor da nota.
export function parseNfcePage(html: string, qr: NfceQr): NfceReceipt | null {
  const text = clean(html);
  const items = readItems(html);

  const totalMatch =
    /Valor a pagar R\$:?\s*([\d.]+,\d{2})/i.exec(text) ??
    /Valor total R\$:?\s*([\d.]+,\d{2})/i.exec(text);
  let cents = totalMatch ? readCents(totalMatch[1]) : null;
  if (cents === null && items.length) {
    cents = items.reduce((sum, item) => sum + item.cents, 0);
  }
  if (cents === null || cents <= 0) return null;

  const store =
    byMarker(html, "txtTopo") ||
    (/Raz[ãa]o Social:?\s*([^|]+?)\s+(?:CNPJ|Inscri)/i.exec(text)?.[1] ?? "");

  const issued = /Emiss[ãa]o:?\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(text);
  const issuedAt = issued ? `${issued[3]}-${issued[2]}-${issued[1]}` : null;

  // A forma de pagamento vem depois de "Forma de pagamento", antes do troco.
  const paymentSection =
    /Forma de pagamento:?([\s\S]*?)(?:Troco|Informa[çc][õo]es|Chave de acesso|$)/i.exec(
      text,
    )?.[1] ?? "";
  const labels = [
    ...html.matchAll(
      /<label[^>]*class="[^"]*\btx\b[^"]*"[^>]*>([\s\S]*?)<\/label>/gi,
    ),
  ].map((match) => clean(match[1]));
  let paymentLabel =
    labels.find((label) => paymentKind(label) !== "other") ?? labels[0] ?? "";
  if (!paymentLabel) {
    paymentLabel =
      paymentNames.find((name) =>
        paymentSection.toLowerCase().includes(name.toLowerCase()),
      ) ?? "";
  }

  return {
    store: store.trim(),
    cnpj: qr.cnpj,
    cents,
    issuedAt,
    payment: paymentKind(paymentLabel),
    paymentLabel,
    items,
  };
}

export function formatCnpj(cnpj: string) {
  return cnpj.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    "$1.$2.$3/$4-$5",
  );
}

// Nome curto para a descrição do lançamento: tira sufixos societários.
export function storeName(store: string, cnpj: string) {
  const name = store
    .replace(/\s+(LTDA|S\.?\/?A\.?|EIRELI|ME|EPP|SA)\.?$/i, "")
    .trim();
  return name || `Loja ${formatCnpj(cnpj)}`;
}
