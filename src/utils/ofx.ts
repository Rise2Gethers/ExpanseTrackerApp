// Leitura de extratos bancários em OFX.
//
// Aceita tanto o OFX com todas as tags fechadas (Nubank) quanto o SGML antigo,
// em que os campos simples não têm tag de fechamento (vários outros bancos).

export type StatementKind =
  "purchase" | "pix" | "boleto" | "invoice" | "investment" | "other";

export type StatementEntry = {
  importKey: string; // identifica o lançamento do banco entre importações
  day: string; // AAAA-MM-DD
  cents: number;
  kind: StatementKind;
  name: string; // estabelecimento ou pessoa, sem CPF nem dados bancários
  cnpj: string | null;
};

export type Statement = {
  bank: string;
  start: string;
  end: string;
  balance: { cents: number; day: string } | null;
  entries: StatementEntry[];
  invalid: number;
};

export class OfxError extends Error {}

export function plainText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function unescape(value: string) {
  return value
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");
}

function field(block: string, name: string) {
  const match = new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(block);
  return match ? unescape(match[1]).replace(/\s+/g, " ").trim() : "";
}

// A data do banco vale como está escrita, sem converter fuso horário.
function readDay(value: string) {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(value);
  if (!match) return "";
  const day = `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === day
    ? day
    : "";
}

// O padrão usa ponto decimal, mas alguns bancos escrevem com vírgula.
function readCents(value: string) {
  const text = value.replace(/\s/g, "");
  const normalized = /,\d{1,2}$/.test(text)
    ? text.replace(/\./g, "").replace(",", ".")
    : text.replace(/,/g, "");
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function readKind(memo: string): StatementKind {
  const text = plainText(memo);
  if (/^PAGAMENTO (DE |DA )?FATURA|^PAGTO FATURA|^FATURA CARTAO/.test(text))
    return "invoice";
  if (/^(APLICACAO|RESGATE)\b/.test(text)) return "investment";
  if (/\bBOLETO\b/.test(text)) return "boleto";
  if (/\bPIX\b|^TRANSFERENCIA|^TED\b|^DOC\b/.test(text)) return "pix";
  if (/^COMPRA\b/.test(text)) return "purchase";
  return "other";
}

// "Compra no débito - PADARIA" → "PADARIA". Em transferências, o que vem
// depois do nome (CPF, banco, agência e conta) é descartado de propósito.
function readName(memo: string) {
  const parts = memo.split(/\s+-\s+/);
  if (parts.length < 2) return memo;
  return parts[1].replace(/^[\d. ]{6,}(?=\D)/, "").trim() || memo;
}

export function parseOfx(input: string): Statement {
  if (!/<OFX>/i.test(input))
    throw new OfxError("Este arquivo não é um extrato em OFX.");
  const statements = input.split(/<STMTRS>/i).slice(1);
  if (!statements.length) {
    throw new OfxError(
      /<CCSTMTRS>/i.test(input)
        ? "Este arquivo é uma fatura de cartão. Por enquanto o app importa só o extrato da conta."
        : "Não há extrato de conta neste arquivo.",
    );
  }
  if (statements.length > 1)
    throw new OfxError(
      "Este arquivo tem mais de uma conta. Exporte o extrato de uma conta por vez.",
    );
  const [statement] = statements;
  const currency = field(statement, "CURDEF");
  if (currency && currency.toUpperCase() !== "BRL")
    throw new OfxError("O app só importa extratos em reais.");

  // Final da conta: separa os códigos de bancos que os repetem entre contas.
  const source = `${field(statement, "BANKID")}-${field(statement, "ACCTID")
    .replace(/\W/g, "")
    .slice(-4)}`;
  const seen = new Map<string, number>();
  const entries: StatementEntry[] = [];
  let invalid = 0;
  for (const piece of statement.split(/<STMTTRN>/i).slice(1)) {
    const block = piece.split(
      /<\/STMTTRN>|<\/BANKTRANLIST>|<LEDGERBAL>/i,
      1,
    )[0];
    const day = readDay(field(block, "DTPOSTED"));
    const cents = readCents(field(block, "TRNAMT"));
    if (!day || cents === null) {
      invalid++;
      continue;
    }
    if (cents === 0) continue;
    const memo = field(block, "MEMO") || field(block, "NAME");
    const fitId = field(block, "FITID") || `${day}/${cents}/${plainText(memo)}`;
    const repeated = (seen.get(fitId) ?? 0) + 1;
    seen.set(fitId, repeated);
    const cnpj = /\b(\d{2})\.(\d{3})\.(\d{3})\/(\d{4})-(\d{2})\b/.exec(memo);
    entries.push({
      importKey: `${source}:${fitId}${repeated > 1 ? `#${repeated}` : ""}`,
      day,
      cents,
      kind: readKind(memo),
      name: readName(memo) || "Sem descrição",
      cnpj: cnpj ? cnpj.slice(1).join("") : null,
    });
  }
  const days = entries.map(({ day }) => day).sort();
  const ledger = statement.split(/<LEDGERBAL>/i)[1] ?? "";
  const balance = readCents(field(ledger, "BALAMT"));
  const balanceDay = readDay(field(ledger, "DTASOF"));
  return {
    bank: field(input, "ORG") || "Banco não informado",
    start: readDay(field(statement, "DTSTART")) || (days[0] ?? ""),
    end: readDay(field(statement, "DTEND")) || (days[days.length - 1] ?? ""),
    balance:
      balance !== null && balanceDay
        ? { cents: balance, day: balanceDay }
        : null,
    entries,
    invalid,
  };
}
